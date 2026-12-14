
import { FieldValue } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { reservationMoney } from "@/src/lib/reservationMoney";
import { normalizeReservationStatus, reservationChildCount } from "@/src/lib/reservations";
import { sessionBudgetRef, sessionStaffing } from "@/src/lib/serverBudgetProjection";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { requireSessionAccess, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { sessionIdOf } from "@/src/lib/sessionCatalog";
import { SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

const round = (value) => Math.round(value * 100) / 100;
const euros = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);
const onSite = (city) => /^\s*sur\s+place\s*$/i.test(String(city || ""));

/** Points à regarder sur un dossier avant d'arrêter les ventes. */
function dossierIssues(raw, status, money) {
  const issues = [];
  if (status === "pending") issues.push({ level: "warning", text: "Demande en attente : à valider ou à refuser." });
  if (status === "waitlist") issues.push({ level: "info", text: "En liste d’attente." });
  if (status !== "validated") return issues;
  if (!money.priced) issues.push({ level: "warning", text: "Pas de devis : le prix n’est pas confirmé." });
  const transport = raw.transport || {};
  const fee = Number(transport.fee ?? raw.transportFee ?? 0) || 0;
  const cities = [transport.departureCity || transport.stationName, transport.returnCity].filter(Boolean);
  if (fee > 0 && cities.length && cities.every(onSite)) {
    issues.push({ level: "warning", text: "Transport facturé " + euros(fee) + " alors que l’aller et le retour sont « Sur place »." });
  }
  const travelling = cities.filter((city) => !onSite(city));
  if (fee === 0 && travelling.length) issues.push({ level: "warning", text: "Transport depuis " + travelling[0] + " sans montant facturé." });
  if (money.remaining > 0.004) {
    const owed = money.funders.filter((funder) => funder.remaining > 0.004).map((funder) => funder.label + " " + euros(funder.remaining));
    issues.push({ level: "info", text: "Reste " + euros(money.remaining) + " à encaisser (" + owed.join(", ") + ")." });
  }
  return issues;
}

async function salesCheck(access) {
  const bookings = await sessionFamilyBookings(access, { statuses: ["validated", "pending", "waitlist"], withMoney: true });
  const totals = { children: 0, dossiers: 0, stay: 0, transport: 0, total: 0, aids: 0, paid: 0, remaining: 0 };
  const dossiers = bookings.map((entry) => {
    const raw = entry.data();
    const status = normalizeReservationStatus(raw.status);
    const money = reservationMoney(raw);
    const children = reservationChildCount(raw);
    if (status === "validated") {
      totals.children += children;
      totals.dossiers += 1;
      for (const key of ["stay", "transport", "total", "aids", "paid", "remaining"]) totals[key] += money[key];
    }
    return {
      id: entry.id, number: raw.numeroDeReservation || entry.id.slice(0, 8), status, children,
      total: money.total, paid: money.paid, remaining: money.remaining, priced: money.priced,
      issues: dossierIssues(raw, status, money),
    };
  });
  for (const key of ["stay", "transport", "total", "aids", "paid", "remaining"]) totals[key] = round(totals[key]);
  const order = { pending: 0, validated: 1, waitlist: 2 };
  dossiers.sort((a, b) => order[a.status] - order[b.status] || String(a.number).localeCompare(String(b.number)));
  const capacity = access.session.capacity;
  const warnings = [];
  if (capacity > 0 && totals.children > capacity) warnings.push("Plus d’enfants validés (" + totals.children + ") que de places (" + capacity + ").");
  return { totals, dossiers, capacity, warnings };
}

export async function GET(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    if (!access.office) throw sessionError("Vérification réservée au bureau.", 403);
    return sessionJson(await salesCheck(access));
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

/** Ouvre ou ferme les réservations de cette date sur le site, dans la fiche séjour. */
async function setBookingOpen(transaction, db, session, open) {
  const ref = db.collection(COLLECTIONS.SEJOURS).doc(session.sejourId);
  const stay = await transaction.get(ref);
  const dates = Array.isArray(stay.get("dates")) ? stay.get("dates") : [];
  const index = dates.findIndex((date) => sessionIdOf(session.sejourId, date) === session.id);
  if (index < 0) throw sessionError("Cette session n’existe plus dans la fiche séjour.", 409);
  const next = dates.map((date, position) => {
    if (position !== index) return date;
    const { bookingOpen: _closed, ...rest } = date;
    return open ? rest : { ...rest, bookingOpen: false };
  });
  return () => transaction.update(ref, { dates: next, updatedAt: FieldValue.serverTimestamp() });
}

export async function POST(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office, archived, actor } = access;
    if (!office || archived) throw sessionError("Le bureau peut clôturer les ventes d’une session active.", 403);
    const body = await request.json().catch(() => null);
    const budgetRef = sessionBudgetRef(db, session);

    if (body?.action === "reopen") {
      await db.runTransaction(async (transaction) => {
        const budget = await transaction.get(budgetRef);
        const writeStay = await setBookingOpen(transaction, db, session, true);
        const closure = budget.get("closure");
        writeStay();
        transaction.set(budgetRef, {
          closure: FieldValue.delete(),
          ...(closure ? { lastClosure: { ...closure, reopenedBy: actor, reopenedAt: FieldValue.serverTimestamp() } } : {}),
          revision: (budget.get("revision") || 0) + 1,
        }, { merge: true });
      });
      return sessionJson({ ok: true });
    }

    if (body?.action !== "close" || body.confirmed !== true) throw sessionError("Confirmez la vérification des ventes finales.", 400);
    const [check, entries] = await Promise.all([salesCheck(access), sessionContractEntries(access)]);
    const staffing = sessionStaffing(session, entries);
    await db.runTransaction(async (transaction) => {
      const budget = await transaction.get(budgetRef);
      if (budget.get("closure")) throw sessionError("Les ventes de cette session sont déjà clôturées.", 409);
      const writeStay = await setBookingOpen(transaction, db, session, false);
      writeStay();
      // L'effectif final fige le budget : les lignes du plan sont recalculées sur ces chiffres.
      transaction.set(budgetRef, {
        closure: {
          closedAt: FieldValue.serverTimestamp(), closedBy: actor,
          childCount: check.totals.children, dossiers: check.totals.dossiers, staffing,
          totals: check.totals,
        },
        revision: (budget.get("revision") || 0) + 1,
      }, { merge: true });
    });
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
