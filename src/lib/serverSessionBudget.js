import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { sessionBudgetBasis, sessionBudgetRef } from "@/src/lib/serverBudgetProjection";
import { reservationMoney } from "@/src/lib/reservationMoney";
import { FAMILY_PAYMENT_METHODS, readManualPayments } from "@/src/lib/reservationPayments";
import { normalizeReservationStatus, reservationChildCount } from "@/src/lib/reservations";
import { bookingChildren } from "@/src/lib/serverChildDocuments";
import { canonicalJson, normalizeSplit, postsFromRows, resolveRow, rowName, storedRow } from "@/src/lib/sessionBudgetRows";

/** Identifiant au format des postes (UUID), toujours le même pour une même ligne : rien n'est recréé. */
export function stableBudgetId(...parts) {
  const hash = createHash("sha256").update(parts.join("|")).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function uniqueLabel(label, taken) {
  const base = String(label || "Dépense").trim().slice(0, 72) || "Dépense";
  let candidate = base;
  for (let suffix = 2; taken.has(rowName(candidate)); suffix += 1) candidate = base + " (" + suffix + ")";
  taken.add(rowName(candidate));
  return candidate;
}

const defaultSplit = (paidBy) => ({ kind: "percent", value: paidBy === "direction" ? 100 : 0 });

/** Répartition reprise d'anciens montants : tout d'un côté, sinon la part de la direction en euros. */
function legacySplit(officeCents, directionCents, fallback) {
  if (officeCents + directionCents === 0) return fallback;
  if (directionCents === 0) return { kind: "percent", value: 0 };
  if (officeCents === 0) return { kind: "percent", value: 100 };
  return { kind: "amount", cents: directionCents };
}

/** Budget enregistré avant les lignes : chaque poste (ou paire siège / direction) devient une ligne. */
function migrateLegacyPosts(sessionId, posts, basis) {
  const groups = new Map();
  for (const post of posts) {
    const key = post.productionKey || "label:" + rowName(post.label);
    const group = groups.get(key) || { key, label: post.label, productionKey: post.productionKey || "", office: null, direction: null };
    group[post.paidBy === "office" ? "office" : "direction"] ||= post;
    groups.set(key, group);
  }
  const lines = basis?.lines || [];
  const taken = new Set();
  return [...groups.values()].map((group) => {
    const line = lines.find((item) => !taken.has(item.key)
      && (item.key === group.productionKey || (!group.productionKey && rowName(item.label) === rowName(group.label))));
    if (line) taken.add(line.key);
    const officeCents = Number(group.office?.amountCents) || 0;
    const directionCents = Number(group.direction?.amountCents) || 0;
    const legacyTotal = officeCents + directionCents;
    // Un montant saisi à la main qui diffère du plan est conservé ; « Revenir au calcul » le remplace.
    const auto = Boolean(line) && (legacyTotal === 0 || Math.abs(legacyTotal - line.cents) <= 100);
    const fallback = line ? defaultSplit(line.paidBy) : defaultSplit(group.office ? "office" : "direction");
    return {
      id: stableBudgetId(sessionId, "row", group.key),
      label: group.label,
      ...(line ? { productionKey: line.key } : {}),
      auto,
      totalCents: auto ? line.cents : legacyTotal,
      split: legacySplit(officeCents, directionCents, fallback),
      officePostId: group.office?.id || stableBudgetId(sessionId, group.key, "office"),
      directionPostId: group.direction?.id || stableBudgetId(sessionId, group.key, "direction"),
    };
  });
}

/**
 * Lignes du budget : celles enregistrées, puis chaque ligne du plan qui n'y est pas encore (sauf si
 * elle a été retirée). Une session archivée garde ses montants enregistrés, sans recalcul.
 */
export function budgetRowsFor(sessionId, stored, basis) {
  const rows = Array.isArray(stored?.rows)
    ? stored.rows.map((row) => ({ ...row, split: normalizeSplit(row.split) }))
    : migrateLegacyPosts(sessionId, stored?.posts || [], basis);
  const removed = new Set(stored?.removedKeys || []);
  const known = new Set(rows.map((row) => row.productionKey).filter(Boolean));
  const taken = new Set(rows.map((row) => rowName(row.label)));
  for (const line of basis?.lines || []) {
    if (known.has(line.key) || removed.has(line.key)) continue;
    rows.push({
      id: stableBudgetId(sessionId, "row", line.key),
      label: uniqueLabel(line.label, taken),
      productionKey: line.key,
      auto: true,
      totalCents: line.cents,
      split: defaultSplit(line.paidBy),
      officePostId: stableBudgetId(sessionId, line.key, "office"),
      directionPostId: stableBudgetId(sessionId, line.key, "direction"),
    });
  }
  const lines = new Map((basis?.lines || []).map((line) => [line.key, line]));
  return rows.map((row) => resolveRow(row, row.productionKey ? lines.get(row.productionKey) : null));
}

/**
 * Budget d'une session, à jour du plan. Les lignes et les postes calculés sont enregistrés quand ils
 * changent (nouvelle ligne de plan, plan modifié, clôture des ventes), pour que les fiches de frais,
 * le récapitulatif et le suivi de production lisent les mêmes montants.
 */
export async function loadSessionBudget(access, { plans, write = !access.archived } = {}) {
  const { db, session, archived } = access;
  const ref = sessionBudgetRef(db, session);
  const snapshot = await ref.get();
  const stored = snapshot.data() || {};
  // Une session archivée garde son budget enregistré tel quel ; sans budget, elle montre le plan, en lecture.
  const frozen = archived && (Array.isArray(stored.rows) || (stored.posts || []).length > 0);
  const basis = frozen ? null : sessionBudgetBasis(access, plans || await loadProductionPlans(db), stored.closure || null);
  const rows = budgetRowsFor(session.id, stored, basis);
  const posts = postsFromRows(rows);
  let revision = stored.revision || 0;
  const storedRows = rows.map(storedRow);
  const changed = canonicalJson(storedRows) !== canonicalJson(stored.rows ?? null)
    || canonicalJson(posts) !== canonicalJson(stored.posts ?? []);
  if (write && !archived && rows.length && changed) {
    revision = await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data() || {};
      // Quelqu'un vient d'enregistrer : on garde sa version, la prochaine lecture se remettra à jour.
      if ((current.revision || 0) !== (stored.revision || 0)) return current.revision || 0;
      transaction.set(ref, { rows: storedRows, posts, revision: revision + 1, syncedAt: FieldValue.serverTimestamp() }, { merge: true });
      return revision + 1;
    });
  }
  return { stored, basis, rows, posts, revision, closure: stored.closure || null };
}

function isoDay(value) {
  if (!value) return "";
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
  const date = typeof value.toDate === "function" ? value.toDate() : value instanceof Date ? value : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

const toCents = (euros) => Math.round((Number(euros) || 0) * 100);

const payerKey = (funder) => funder.kind === "family" ? "family"
  : funder.kind + ":" + funder.label.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const byRemaining = (a, b) => b.remainingCents - a.remainingCents || b.expectedCents - a.expectedCents;

/**
 * Qui doit combien pour la session : ce que chaque payeur (CAF, ASE, autre structure, familles)
 * doit sur les dossiers validés, ce qu'il a déjà versé et ce qu'il reste à recevoir, avec le détail
 * par dossier. Les demandes en attente ou sur liste d'attente ne comptent pas : rien n'est sûr.
 */
function sessionDues(validated) {
  const payers = new Map();
  const files = [];
  for (const { entry, raw, money } of validated) {
    const file = {
      id: entry.id, number: raw.numeroDeReservation || entry.id.slice(0, 8),
      children: bookingChildren(raw).map((child) => child.name), estimated: !money.priced,
      expectedCents: toCents(money.total), paidCents: toCents(money.paid), remainingCents: toCents(money.remaining),
      parts: [],
    };
    for (const funder of money.funders) {
      const part = {
        key: payerKey(funder), kind: funder.kind, label: funder.kind === "family" ? "Famille" : funder.label,
        expectedCents: toCents(funder.amount), paidCents: toCents(funder.paid), remainingCents: toCents(funder.remaining),
      };
      if (part.expectedCents <= 0 && part.paidCents <= 0) continue;
      file.parts.push(part);
      const payer = payers.get(part.key) || {
        key: part.key, kind: part.kind, label: part.kind === "family" ? "Familles" : part.label,
        expectedCents: 0, paidCents: 0, remainingCents: 0, files: [],
      };
      payer.expectedCents += part.expectedCents;
      payer.paidCents += part.paidCents;
      payer.remainingCents += part.remainingCents;
      payer.files.push({
        id: file.id, number: file.number, children: file.children, estimated: file.estimated,
        expectedCents: part.expectedCents, paidCents: part.paidCents, remainingCents: part.remainingCents,
      });
      payers.set(part.key, payer);
    }
    file.parts.sort(byRemaining);
    files.push(file);
  }
  const sum = (key) => files.reduce((total, file) => total + file[key], 0);
  return {
    payers: [...payers.values()].sort(byRemaining).map((payer) => ({ ...payer, files: payer.files.sort(byRemaining) })),
    files: files.sort(byRemaining),
    expectedCents: sum("expectedCents"), paidCents: sum("paidCents"), remainingCents: sum("remainingCents"),
    estimatedFiles: files.filter((file) => file.estimated).length,
  };
}

/**
 * Argent reçu pour la session, quel que soit le payeur : paiements des familles (virement, chèque,
 * en ligne…), aides versées (CAF, structures) et autres recettes saisies sur la session.
 * Ventes et sommes dues : dossiers validés seulement (une demande en attente n'est pas sûre).
 */
export function sessionReceipts(bookings, incomes = []) {
  const received = [];
  const validated = [];
  let validatedChildren = 0;
  // Ventes : ce que doivent les dossiers validés (familles et aides), que l'argent soit arrivé ou non.
  // Prix moyen : prix du séjour après remise, sans le transport, des dossiers validés qui ont un devis.
  const sales = { validatedCents: 0, validatedRemainingCents: 0, stayCents: 0, stayChildren: 0, averageStayCents: 0 };
  for (const entry of bookings) {
    const raw = entry.data();
    const status = normalizeReservationStatus(raw.status);
    if (status === "cancelled") continue;
    const file = "Dossier " + (raw.numeroDeReservation || entry.id.slice(0, 8));
    const money = reservationMoney(raw);
    if (status === "validated") {
      validated.push({ entry, raw, money });
      validatedChildren += reservationChildCount(raw);
      sales.validatedCents += toCents(money.total);
      sales.validatedRemainingCents += toCents(money.remaining);
      if (money.priced) {
        sales.stayCents += toCents(money.stay);
        sales.stayChildren += reservationChildCount(raw);
      }
    }
    // Un acompte versé sur une demande pas encore validée est bien arrivé : il reste dans les recettes.
    const manual = readManualPayments(raw.payment).filter((payment) => !payment.cancelledAt);
    let manualCents = 0;
    for (const payment of manual) {
      manualCents += toCents(payment.amount);
      received.push({
        id: entry.id + ":" + payment.id, date: payment.date, amountCents: toCents(payment.amount), source: "family",
        label: FAMILY_PAYMENT_METHODS[payment.method] || "Paiement", detail: [file, payment.reference && "réf. " + payment.reference].filter(Boolean).join(" · "),
      });
    }
    const restCents = toCents(money.family.paid) - manualCents;
    if (restCents > 0) {
      const online = Boolean(raw.payment?.lastStripePaymentAt || raw.payment?.stripePaymentIntentIds?.length);
      received.push({
        id: entry.id + ":famille", date: isoDay(raw.payment?.lastStripePaymentAt), amountCents: restCents, source: "family",
        label: online ? "Paiement en ligne" : "Paiement de la famille", detail: file,
      });
    }
    for (const funder of money.funders) {
      if (funder.kind === "family" || !(funder.paid > 0)) continue;
      received.push({ id: entry.id + ":" + funder.id, date: "", amountCents: toCents(funder.paid), source: "funder", label: funder.label, detail: file });
    }
  }
  let otherCents = 0;
  for (const income of incomes) {
    if (income.status === "cancelled") continue;
    otherCents += income.amountCents;
    received.push({
      id: income.id, date: income.date, amountCents: income.amountCents, source: "other",
      label: income.label, detail: [income.from, income.reference && "réf. " + income.reference].filter(Boolean).join(" · "), cancellable: true,
    });
  }
  received.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.amountCents - a.amountCents);
  sales.averageStayCents = sales.stayChildren > 0 ? Math.round(sales.stayCents / sales.stayChildren) : 0;
  return {
    validatedChildren, sales, received, totalCents: received.reduce((sum, item) => sum + item.amountCents, 0),
    dues: { ...sessionDues(validated), otherCents },
  };
}
