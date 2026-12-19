
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { requireSessionAccess, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { downloadSessionFile, isOperationId, readSessionForm, recordSessionFile, saveSessionFile } from "@/src/lib/serverSessionFiles";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { defaultScenarioCounts, isSessionDirector, sessionBudgetRef, sessionBudgetDirectors, sessionBudgetProjection, sessionBudgetScenarios } from "@/src/lib/serverBudgetProjection";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { budgetRowsFor, loadSessionBudget, sessionReceipts, stableBudgetId } from "@/src/lib/serverSessionBudget";
import { MAX_BUDGET_ROWS, postsFromRows, rowName, storedRow } from "@/src/lib/sessionBudgetRows";
import { budgetPostIdentity, budgetPostPayer, isDirectionBudgetPost, MAX_SESSION_BUDGET_POSTS, SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

function amountInCents(value, minimum = 0) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(text)) throw sessionError("Saisissez un montant valide en euros.", 400);
  const cents = Math.round(Number(text) * 100);
  if (cents < minimum) throw sessionError("Le montant doit être supérieur à zéro.", 400);
  return cents;
}

function isDay(date) {
  const parsed = new Date(String(date) + "T12:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(String(date)) && Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date);
}

function displayExpense(entry) {
  const { postId, amountCents, label, date, author, spentBy, status, reviewNote, fileName, reportId } = entry.data();
  // « Dépensé par » : la personne qui a payé, à défaut celle qui a saisi la dépense.
  return { id: entry.id, postId, amountCents, label, date, author, spentBy: spentBy || author || "", status, reviewNote, fileName, fromReport: Boolean(reportId) };
}

function displayIncome(entry) {
  const { date, label, from, reference, amountCents, status, author } = entry.data();
  return { id: entry.id, date, label, from: from || "", reference: reference || "", amountCents, status: status || "active", author: author || "" };
}

export async function GET(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office, direction, archived, actor } = access;
    const query = new URL(request.url).searchParams;
    if (query.get("vue") === "projection") {
      if (!office) throw sessionError("Prévisionnel réservé au bureau.", 403);
      return sessionJson(await sessionBudgetProjection(access));
    }

    const ref = sessionBudgetRef(db, session);
    const receiptId = query.get("justificatif");
    if (receiptId !== null) {
      if (!isOperationId(receiptId)) throw sessionError("Justificatif introuvable.", 404);
      const entry = await ref.collection("expenses").doc(receiptId).get();
      if (!office && entry.exists) {
        const posts = (await ref.get()).data()?.posts || [];
        if (!posts.some((post) => post.id === entry.data().postId && isDirectionBudgetPost(post))) {
          throw sessionError("Justificatif introuvable.", 404);
        }
      }
      return await downloadSessionFile(entry.data());
    }

    const assignments = office ? sessionContractEntries(access) : null;
    const plans = await loadProductionPlans(db);
    const [budget, expenses, projection, directors, bookings, incomes] = await Promise.all([
      loadSessionBudget(access, { plans }),
      ref.collection("expenses").orderBy("createdAt", "desc").get(),
      office ? sessionBudgetProjection(access, assignments, plans) : null,
      office && !archived ? sessionBudgetDirectors(access, assignments) : [],
      office ? sessionFamilyBookings(access, { statuses: ["validated", "pending", "waitlist"], withMoney: true }) : [],
      office ? ref.collection("incomes").get() : null,
    ]);
    const allExpenses = expenses.docs.map(displayExpense).sort((left, right) => right.date.localeCompare(left.date));
    const used = new Set(allExpenses.filter((expense) => !["rejected", "cancelled"].includes(expense.status)).map((expense) => expense.postId));
    // La direction ne reçoit que ses postes (ceux qui ont une enveloppe ou des dépenses), jamais ceux du siège.
    const posts = budget.posts.filter((post) => office || (isDirectionBudgetPost(post) && (post.amountCents > 0 || used.has(post.id))));
    const visiblePostIds = new Set(posts.map((post) => post.id));
    const otherIncomes = incomes ? incomes.docs.map(displayIncome) : [];
    // Colonnes de comparaison : dépenses avec les enfants validés, et prévisions à effectif choisi.
    const scenarioCounts = Array.isArray(budget.stored.scenarios) ? budget.stored.scenarios : defaultScenarioCounts(access, plans);
    const current = projection?.model && {
      childCount: projection.confirmed, staffCount: projection.model.currentStaff, totalCents: projection.model.totalCents,
      lines: Object.fromEntries(projection.model.lines.map((line) => [line.key, line.totalCents])),
    };
    return sessionJson({
      posts,
      revision: budget.revision,
      expenses: allExpenses.filter((expense) => office || visiblePostIds.has(expense.postId)),
      ...(office ? {
        rows: budget.rows,
        removedKeys: budget.stored.removedKeys || [],
        basis: budget.basis && { name: budget.basis.name, source: budget.basis.source, childCount: budget.basis.childCount, staffCount: budget.basis.staffCount },
        closure: budget.closure && { ...budget.closure, closedAt: budget.closure.closedAt?.toDate?.().toISOString() || "" },
        bookingOpen: session.bookingOpen,
        receipts: sessionReceipts(bookings, otherIncomes),
        projection, directors, assignmentId: budget.stored.assignmentId || "",
        current: current || null,
        scenarios: sessionBudgetScenarios(access, plans, scenarioCounts),
        canEditScenarios: Boolean(current),
      } : {}),
      scope: office ? "office" : "direction",
      me: actor.name,
      canManage: office && !archived,
      canSpend: (office || direction) && !archived,
      preview: Boolean(access.preview),
    });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

/** Ligne envoyée par le tableau de répartition, contrôlée. */
function readRow(input) {
  const label = typeof input?.label === "string" ? input.label.trim() : "";
  if (!isOperationId(input?.id) || !label || label.length > 80) throw sessionError("Renseignez le libellé de chaque poste.", 400);
  const split = input.split?.kind === "amount"
    ? { kind: "amount", cents: amountInCents(input.split.amount) }
    : { kind: "percent", value: Number(String(input.split?.value ?? "0").replace(",", ".")) };
  if (split.kind === "percent" && !(split.value >= 0 && split.value <= 100)) throw sessionError("La part de la direction va de 0 à 100 %.", 400);
  return { id: input.id, label, auto: input.auto === true, total: input.total, split };
}

async function saveRows(access, body) {
  const { db, session, actor } = access;
  if (!Array.isArray(body.rows) || body.rows.length > MAX_BUDGET_ROWS || !Number.isInteger(body.revision)) {
    throw sessionError("Le budget est incomplet ou contient plus de " + MAX_BUDGET_ROWS + " postes.", 400);
  }
  const incoming = body.rows.map(readRow);
  if (new Set(incoming.map((row) => row.id)).size !== incoming.length) throw sessionError("Chaque poste doit avoir une référence distincte.", 400);
  if (new Set(incoming.map((row) => rowName(row.label))).size !== incoming.length) throw sessionError("Utilisez des libellés différents pour chaque poste.", 400);
  if (body.assignmentId != null && (typeof body.assignmentId !== "string" || body.assignmentId.length > 180 || /[/\\]/.test(body.assignmentId))) {
    throw sessionError("Affectation de direction invalide.", 400);
  }
  const restore = body.restorePlan === true;
  const budget = await loadSessionBudget(access, { write: false });
  const ref = sessionBudgetRef(db, session);

  await db.runTransaction(async (transaction) => {
    const current = (await transaction.get(ref)).data() || {};
    if ((current.revision || 0) !== body.revision) {
      throw sessionError("Ce budget a été modifié. Actualisez la page avant d’enregistrer votre version.", 409);
    }
    const previous = new Map(budgetRowsFor(session.id, current, budget.basis).map((row) => [row.id, row]));
    const lines = new Map((budget.basis?.lines || []).map((line) => [line.key, line]));
    const rows = incoming.map((input) => {
      const known = previous.get(input.id);
      const line = known?.productionKey ? lines.get(known.productionKey) : null;
      const auto = Boolean(line) && input.auto;
      return {
        id: input.id,
        label: input.label,
        ...(known?.productionKey ? { productionKey: known.productionKey } : {}),
        auto,
        totalCents: auto ? line.cents : amountInCents(input.total),
        split: input.split,
        officePostId: known?.officePostId || stableBudgetId(session.id, input.id, "office"),
        directionPostId: known?.directionPostId || stableBudgetId(session.id, input.id, "direction"),
      };
    });
    const kept = new Set(rows.map((row) => row.id));
    const removed = [...previous.values()].filter((row) => !kept.has(row.id));
    for (const row of removed) {
      const usage = await transaction.get(ref.collection("expenses").where("postId", "in", [row.officePostId, row.directionPostId]).limit(1));
      if (!usage.empty) throw sessionError("Le poste « " + row.label + " » contient des dépenses : il ne peut pas être retiré.", 409);
    }
    const keys = new Set(rows.map((row) => row.productionKey).filter(Boolean));
    const removedKeys = restore ? [] : [...new Set([...(current.removedKeys || []), ...removed.map((row) => row.productionKey).filter(Boolean)])]
      .filter((key) => !keys.has(key));
    const resolved = budgetRowsFor(session.id, { rows, removedKeys }, budget.basis);
    const posts = postsFromRows(resolved);
    if (posts.length > MAX_SESSION_BUDGET_POSTS * 2) throw sessionError("Ce budget contient trop de postes.", 400);
    if (new Set(posts.map(budgetPostIdentity)).size !== posts.length) throw sessionError("Utilisez des libellés différents pour chaque poste.", 400);

    const assignmentId = body.assignmentId ?? current.assignmentId ?? "";
    if (assignmentId && body.assignmentId != null) {
      const assignment = await transaction.get(db.collection(COLLECTIONS.STAFF_CONTRACTS).doc(assignmentId));
      if (!assignment.exists || !(await isSessionDirector(assignment.data(), access))) {
        throw sessionError("Cette personne ne dirige plus la session. Choisissez une affectation à jour.", 409);
      }
    }
    transaction.set(ref, {
      rows: resolved.map(storedRow), posts, removedKeys, assignmentId,
      revision: body.revision + 1, updatedBy: actor, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

async function saveIncome(access, body) {
  const { db, session, actor } = access;
  const entry = sessionBudgetRef(db, session).collection("incomes");
  if (body.action === "cancelIncome") {
    if (!isOperationId(body.id)) throw sessionError("Recette introuvable.", 404);
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(entry.doc(body.id));
      if (!existing.exists || existing.get("status") === "cancelled") throw sessionError("Cette recette n’existe plus. Actualisez le budget.", 409);
      transaction.update(entry.doc(body.id), { status: "cancelled", cancelledBy: actor, cancelledAt: FieldValue.serverTimestamp() });
    });
    return;
  }
  const label = String(body.label || "").trim().replace(/\s+/g, " ");
  const from = String(body.from || "").trim().replace(/\s+/g, " ");
  const reference = String(body.reference || "").trim().replace(/\s+/g, " ");
  if (!isOperationId(body.id) || !label || label.length > 140 || from.length > 80 || reference.length > 80 || !isDay(body.date)) {
    throw sessionError("Renseignez la date, le libellé et le montant de la recette.", 400);
  }
  const amountCents = amountInCents(body.amount, 1);
  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(entry.doc(body.id));
    if (existing.exists) {
      if (existing.get("authorUid") !== actor.uid) throw sessionError("Cette référence a déjà été utilisée. Ouvrez une nouvelle saisie.", 409);
      return;
    }
    transaction.create(entry.doc(body.id), {
      date: body.date, label, from, reference, amountCents, status: "active",
      author: actor.name, authorUid: actor.uid, createdAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function PATCH(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office, archived, actor } = access;
    const body = await request.json().catch(() => null);
    const ref = sessionBudgetRef(db, session);
    // Les effectifs de prévision ne touchent à aucun montant : le bureau peut les choisir même sur une session archivée.
    if (office && body?.action === "scenarios") {
      const counts = Array.isArray(body.counts) ? body.counts.map(Number) : null;
      if (!counts || counts.length > 3 || counts.some((count) => !Number.isInteger(count) || count < 1 || count > 500)) {
        throw sessionError("Indiquez jusqu’à trois effectifs, entre 1 et 500 enfants.", 400);
      }
      await ref.set({ scenarios: [...new Set(counts)].sort((a, b) => a - b), scenariosUpdatedBy: actor }, { merge: true });
      return sessionJson({ ok: true });
    }
    if (!office || archived) throw sessionError("Le bureau peut modifier le budget d’une session active.", 403);
    if (["addIncome", "cancelIncome"].includes(body?.action)) {
      await saveIncome(access, body);
      return sessionJson({ ok: true });
    }
    if (["review", "cancelExpense"].includes(body?.action)) {
      const cancel = body.action === "cancelExpense";
      const status = cancel ? "cancelled" : body.status;
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!isOperationId(body.id) || !["validated", "rejected", "cancelled"].includes(status)
          || (!cancel && status === "cancelled") || note.length > 300 || (status !== "validated" && !note)) {
        throw sessionError("Vérifiez la décision et indiquez un motif si une correction est nécessaire.", 400);
      }
      const expense = ref.collection("expenses").doc(body.id);
      await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(expense);
        if (!existing.exists) throw sessionError("Dépense introuvable.", 404);
        const record = existing.data();
        if (cancel ? record.status !== "validated" : record.status !== "submitted") {
          throw sessionError("Cette dépense ne peut plus être modifiée. Actualisez le budget.", 409);
        }
        transaction.update(expense, {
          status, reviewNote: note, reviewedBy: actor, reviewedAt: FieldValue.serverTimestamp(),
        });
      });
      return sessionJson({ ok: true });
    }
    if (body?.action !== "budget") throw sessionError("Action inconnue.", 400);
    await saveRows(access, body);
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office, direction, archived, actor } = access;
    if ((!office && !direction) || archived) throw sessionError("Le siège et la direction peuvent saisir les dépenses d’une session active.", 403);
    const form = await readSessionForm(request);
    const id = form.get("id");
    const postId = form.get("postId");
    const newPostLabel = String(form.get("newPostLabel") || "").trim();
    const label = String(form.get("label") || "").trim();
    // La personne qui a payé (un·e adjoint·e, un·e animateur·rice…), sinon celle qui saisit.
    const spentBy = String(form.get("spentBy") || "").trim().replace(/\s+/g, " ") || actor.name;
    const date = String(form.get("date") || "");
    const choosingPost = isOperationId(postId) && !newPostLabel;
    const creatingPost = office && !postId && newPostLabel && newPostLabel.length <= 80;
    if (!isOperationId(id) || (!choosingPost && !creatingPost) || label.length > 140 || spentBy.length > 80 || !isDay(date)) {
      throw sessionError("Renseignez le poste et la date de la dépense.", 400);
    }
    const amountCents = amountInCents(form.get("amount"), 1);
    const ref = sessionBudgetRef(db, session);
    const entry = ref.collection("expenses").doc(id);
    const retry = (existing) => {
      if (existing.get("authorUid") !== actor.uid) {
        throw sessionError("Cette référence a déjà été utilisée. Ouvrez une nouvelle saisie.", 409);
      }
    };
    const previous = await entry.get();
    if (previous.exists) {
      retry(previous);
      return sessionJson({ ok: true, postId: previous.get("postId") });
    }
    // Les lignes du plan sont enregistrées avant la saisie, pour que le poste choisi existe.
    await loadSessionBudget(access);
    let savedPostId = "";

    const receipt = form.get("file");
    const hasReceipt = typeof receipt === "string" ? Boolean(receipt) : Boolean(receipt?.size);
    const file = !office || hasReceipt ? await saveSessionFile(receipt, "session-budget-receipts/" + session.id) : null;
    const commit = () => db.runTransaction(async (transaction) => {
      const [budget, existing] = await transaction.getAll(ref, entry);
      if (existing.exists) {
        retry(existing);
        return false;
      }
      const saved = budget.data() || {};
      const posts = saved.posts || [];
      // Le bureau saisit sur tous les postes (siège comme direction) ; la direction, sur les siens seulement.
      let post = choosingPost
        ? posts.find((item) => item.id === postId && (office || isDirectionBudgetPost(item)))
        : posts.find((item) => budgetPostIdentity(item) === budgetPostIdentity({ label: newPostLabel, paidBy: "office" }));
      if (!post) {
        if (!creatingPost) throw sessionError("Ce poste n’est plus disponible. Actualisez le budget.", 409);
        const rows = Array.isArray(saved.rows) ? saved.rows : [];
        if (rows.length >= MAX_BUDGET_ROWS) throw sessionError("Ce budget a déjà atteint la limite de " + MAX_BUDGET_ROWS + " postes.", 409);
        if (posts.some((item) => rowName(item.label) === rowName(newPostLabel))) throw sessionError("Ce poste existe déjà : choisissez-le dans la liste.", 409);
        // Nouveau poste du siège : une ligne à 0 €, à répartir ensuite dans le tableau.
        const rowId = randomUUID();
        const row = {
          id: rowId, label: newPostLabel, auto: false, totalCents: 0, split: { kind: "percent", value: 0 },
          officePostId: stableBudgetId(session.id, rowId, "office"), directionPostId: stableBudgetId(session.id, rowId, "direction"),
        };
        const created = postsFromRows([{ ...row, officeCents: 0, directionCents: 0 }]);
        post = created[0];
        transaction.set(ref, {
          rows: [...rows, row], posts: [...posts, ...created],
          revision: (saved.revision || 0) + 1, updatedBy: actor, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      transaction.create(entry, {
        postId: post.id, paidBy: budgetPostPayer(post), label: label || post.label, date, amountCents, ...file,
        spentBy, author: actor.name, authorUid: actor.uid, enteredBy: office ? "office" : "direction",
        // Saisie du bureau : validée d'office. Saisie de la direction : à vérifier par le bureau.
        status: office ? "validated" : "submitted",
        createdAt: FieldValue.serverTimestamp(),
      });
      savedPostId = post.id;
      return true;
    });
    if (file) await recordSessionFile(entry, file, commit);
    else await commit();
    return sessionJson({ ok: true, postId: savedPostId }, 201);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
