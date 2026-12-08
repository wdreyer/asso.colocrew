
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { requireSessionAccess, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { downloadSessionFile, isOperationId, readSessionForm, recordSessionFile, saveSessionFile } from "@/src/lib/serverSessionFiles";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { isSessionDirector, sessionBudgetRef, sessionBudgetDirectors, sessionBudgetProjection } from "@/src/lib/serverBudgetProjection";
import { sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { budgetPostIdentity, budgetPostPayer, isDirectionBudgetPost, MAX_SESSION_BUDGET_POSTS, SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

function amountInCents(value, minimum = 0) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(text)) throw sessionError("Saisissez un montant valide en euros.", 400);
  const cents = Math.round(Number(text) * 100);
  if (cents < minimum) throw sessionError("Le montant de la dépense doit être supérieur à zéro.", 400);
  return cents;
}

function displayExpense(entry) {
  const { postId, amountCents, label, date, author, spentBy, status, reviewNote, fileName, reportId } = entry.data();
  // « Dépensé par » : la personne qui a payé, à défaut celle qui a saisi la dépense.
  return { id: entry.id, postId, amountCents, label, date, author, spentBy: spentBy || author || "", status, reviewNote, fileName, fromReport: Boolean(reportId) };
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
    const [budget, expenses, projection, directors] = await Promise.all([
      ref.get(),
      ref.collection("expenses").orderBy("createdAt", "desc").get(),
      office ? sessionBudgetProjection(access, assignments) : null,
      office && !archived ? sessionBudgetDirectors(access, assignments) : [],
    ]);
    const saved = budget.data();
    // La direction ne reçoit jamais les postes ni les dépenses du siège ; le bureau voit tout.
    const posts = (saved?.posts || []).filter((post) => office || isDirectionBudgetPost(post));
    const visiblePostIds = new Set(posts.map((post) => post.id));
    return sessionJson({
      posts,
      revision: saved?.revision || 0,
      expenses: expenses.docs.map(displayExpense).filter((expense) => office || visiblePostIds.has(expense.postId))
        .sort((left, right) => right.date.localeCompare(left.date)),
      ...(office ? { projection, directors, assignmentId: saved?.assignmentId || "" } : {}),
      scope: office ? "office" : "direction",
      me: actor.name,
      canManage: office && !archived,
      canSpend: (office || direction) && !archived,
    });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office, archived, actor } = access;
    if (!office || archived) throw sessionError("Le bureau peut modifier le budget d’une session active.", 403);
    const body = await request.json().catch(() => null);
    const ref = sessionBudgetRef(db, session);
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

    if (body?.action !== "budget" || !Array.isArray(body.posts) || body.posts.length > MAX_SESSION_BUDGET_POSTS || !Number.isInteger(body.revision)) {
      throw sessionError("Le budget est incomplet ou contient plus de 100 postes.", 400);
    }
    const posts = body.posts.map((post) => {
      const label = typeof post?.label === "string" ? post.label.trim() : "";
      if (!isOperationId(post?.id) || !label || label.length > 80) throw sessionError("Renseignez le libellé de chaque poste.", 400);
      if (post.paidBy != null && !["office", "direction"].includes(post.paidBy)) throw sessionError("Choisissez qui règle chaque poste.", 400);
      if (post.productionKey && !/^[0-9a-f]{24}$/.test(post.productionKey)) throw sessionError("Référence de production invalide.", 400);
      return { id: post.id, label, amountCents: amountInCents(post.amount), paidBy: post.paidBy, productionKey: post.productionKey };
    });
    if (new Set(posts.map((post) => post.id)).size !== posts.length) {
      throw sessionError("Chaque poste doit avoir une référence distincte.", 400);
    }
    if (body.assignmentId != null && (typeof body.assignmentId !== "string" || body.assignmentId.length > 180 || /[/\\]/.test(body.assignmentId))) {
      throw sessionError("Affectation de direction invalide.", 400);
    }
    await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data();
      if ((current?.revision || 0) !== body.revision) {
        throw sessionError("Ce budget a été modifié. Actualisez la page avant d’enregistrer votre version.", 409);
      }
      const previous = new Map((current?.posts || []).map((post) => [post.id, post]));
      const nextPosts = posts.map(({ id, label, amountCents, paidBy, productionKey }) => ({
        id, label, amountCents, paidBy: paidBy || previous.get(id)?.paidBy || "direction",
        ...(productionKey || previous.get(id)?.productionKey ? { productionKey: productionKey || previous.get(id).productionKey } : {}),
      }));
      if (new Set(nextPosts.map(budgetPostIdentity)).size !== nextPosts.length) {
        throw sessionError("Utilisez des libellés différents pour les postes d’un même payeur.", 400);
      }
      const byId = new Map(nextPosts.map((post) => [post.id, post]));
      for (const post of previous.values()) {
        const next = byId.get(post.id);
        if (next && budgetPostPayer(next) === budgetPostPayer(post)) continue;
        const usage = await transaction.get(ref.collection("expenses").where("postId", "==", post.id).limit(1));
        if (!usage.empty) throw sessionError("Le poste « " + post.label + " » contient des dépenses. Conservez son payeur.", 409);
      }
      const assignmentId = body.assignmentId ?? current?.assignmentId ?? "";
      if (assignmentId && body.assignmentId != null) {
        const assignment = await transaction.get(db.collection(COLLECTIONS.STAFF_CONTRACTS).doc(assignmentId));
        if (!assignment.exists || !(await isSessionDirector(assignment.data(), access))) {
          throw sessionError("Cette personne ne dirige plus la session. Choisissez une affectation à jour.", 409);
        }
      }
      transaction.set(ref, { posts: nextPosts, assignmentId, revision: body.revision + 1, updatedBy: actor, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request, { params }) {
  try {
    const { sessionId } = await params;
    const { db, session, office, direction, archived, actor } = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    if ((!office && !direction) || archived) throw sessionError("Le siège et la direction peuvent saisir les dépenses d’une session active.", 403);
    const form = await readSessionForm(request);
    const id = form.get("id");
    const postId = form.get("postId");
    const newPostLabel = String(form.get("newPostLabel") || "").trim();
    const label = String(form.get("label") || "").trim();
    // La personne qui a payé (un·e adjoint·e, un·e animateur·rice…), sinon celle qui saisit.
    const spentBy = String(form.get("spentBy") || "").trim().replace(/\s+/g, " ") || actor.name;
    const date = String(form.get("date") || "");
    const parsedDate = new Date(date + "T12:00:00Z");
    const choosingPost = isOperationId(postId) && !newPostLabel;
    const creatingPost = office && !postId && newPostLabel && newPostLabel.length <= 80;
    if (!isOperationId(id) || (!choosingPost && !creatingPost) || label.length > 140 || spentBy.length > 80
        || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || !parsedDate.toISOString().startsWith(date)) {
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
      const saved = budget.data();
      const posts = saved?.posts || [];
      // Le bureau saisit sur tous les postes (siège comme direction) ; la direction, sur les siens seulement.
      let post = choosingPost
        ? posts.find((item) => item.id === postId && (office || isDirectionBudgetPost(item)))
        : posts.find((item) => budgetPostIdentity(item) === budgetPostIdentity({ label: newPostLabel, paidBy: "office" }));
      if (!post) {
        if (!creatingPost) throw sessionError("Ce poste n’est plus disponible. Actualisez le budget.", 409);
        if (posts.length >= MAX_SESSION_BUDGET_POSTS) throw sessionError("Ce budget a déjà atteint la limite de 100 postes.", 409);
        post = { id: randomUUID(), label: newPostLabel, paidBy: "office", amountCents: 0 };
        transaction.set(ref, { posts: [...posts, post], revision: (saved?.revision || 0) + 1, updatedBy: actor, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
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
