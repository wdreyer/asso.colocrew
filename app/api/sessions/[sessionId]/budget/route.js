
import { FieldValue } from "firebase-admin/firestore";
import { requireSessionAccess, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { downloadSessionFile, isOperationId, readSessionForm, recordSessionFile, saveSessionFile } from "@/src/lib/serverSessionFiles";
import { SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

function budgetRef(db, session) {
  return db.collection("session_budgets").doc(session.id);
}

function amountInCents(value, minimum = 0) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(text)) throw sessionError("Saisissez un montant valide en euros.", 400);
  const cents = Math.round(Number(text) * 100);
  if (cents < minimum) throw sessionError("Le montant de la dépense doit être supérieur à zéro.", 400);
  return cents;
}

function displayExpense(entry) {
  const { postId, amountCents, label, date, author, status, reviewNote, fileName } = entry.data();
  return { id: entry.id, postId, amountCents, label, date, author, status, reviewNote, fileName };
}

export async function GET(request, { params }) {
  try {
    const { sessionId } = await params;
    const { db, session, office, direction, archived } = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const ref = budgetRef(db, session);
    const receiptId = new URL(request.url).searchParams.get("justificatif");
    if (receiptId !== null) {
      if (!isOperationId(receiptId)) throw sessionError("Justificatif introuvable.", 404);
      const entry = await ref.collection("expenses").doc(receiptId).get();
      return await downloadSessionFile(entry.data());
    }
    const [budget, expenses] = await Promise.all([
      ref.get(),
      ref.collection("expenses").orderBy("createdAt", "desc").get(),
    ]);
    return sessionJson({
      posts: budget.data()?.posts || [],
      revision: budget.data()?.revision || 0,
      expenses: expenses.docs.map(displayExpense).sort((left, right) => right.date.localeCompare(left.date)),
      canManage: office && !archived,
      canSpend: direction && !archived,
    });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const { sessionId } = await params;
    const { db, session, office, archived, actor } = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    if (!office || archived) throw sessionError("Le bureau peut modifier le budget d’une session active.", 403);
    const body = await request.json().catch(() => null);
    const ref = budgetRef(db, session);
    if (body?.action === "review") {
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!isOperationId(body.id) || !["validated", "rejected"].includes(body.status) || note.length > 300 || (body.status === "rejected" && !note)) {
        throw sessionError("Vérifiez la décision et indiquez un motif si une correction est nécessaire.", 400);
      }
      const expense = ref.collection("expenses").doc(body.id);
      await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(expense);
        if (!existing.exists) throw sessionError("Dépense introuvable.", 404);
        if (existing.data().status !== "submitted") throw sessionError("Cette dépense a déjà été vérifiée. Actualisez le budget.", 409);
        transaction.update(expense, {
          status: body.status, reviewNote: note, reviewedBy: actor, reviewedAt: FieldValue.serverTimestamp(),
        });
      });
      return sessionJson({ ok: true });
    }

    if (body?.action !== "budget" || !Array.isArray(body.posts) || body.posts.length > 30 || !Number.isInteger(body.revision)) {
      throw sessionError("Le budget est incomplet ou contient plus de 30 postes.", 400);
    }
    const posts = body.posts.map((post) => {
      const label = typeof post?.label === "string" ? post.label.trim() : "";
      if (!isOperationId(post?.id) || !label || label.length > 80) throw sessionError("Renseignez le libellé de chaque poste.", 400);
      return { id: post.id, label, amountCents: amountInCents(post.amount) };
    });
    if (new Set(posts.map((post) => post.id)).size !== posts.length
        || new Set(posts.map((post) => post.label.toLocaleLowerCase("fr"))).size !== posts.length) {
      throw sessionError("Chaque poste doit avoir un libellé distinct.", 400);
    }
    await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data();
      if ((current?.revision || 0) !== body.revision) {
        throw sessionError("Ce budget a été modifié. Actualisez la page avant d’enregistrer votre version.", 409);
      }
      const ids = new Set(posts.map((post) => post.id));
      for (const removed of (current?.posts || []).filter((post) => !ids.has(post.id))) {
        const usage = await transaction.get(ref.collection("expenses").where("postId", "==", removed.id).limit(1));
        if (!usage.empty) throw sessionError("Le poste « " + removed.label + " » contient des dépenses et doit rester dans le budget.", 409);
      }
      transaction.set(ref, { posts, revision: body.revision + 1, updatedBy: actor, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request, { params }) {
  try {
    const { sessionId } = await params;
    const { db, session, direction, archived, actor } = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    if (!direction || archived) throw sessionError("La direction de la session peut saisir les dépenses.", 403);
    const form = await readSessionForm(request);
    const id = form.get("id");
    const postId = form.get("postId");
    const label = String(form.get("label") || "").trim();
    const date = String(form.get("date") || "");
    const parsedDate = new Date(date + "T12:00:00Z");
    if (!isOperationId(id) || !isOperationId(postId) || !label || label.length > 140
        || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || !parsedDate.toISOString().startsWith(date)) {
      throw sessionError("Renseignez le poste, le libellé et la date de la dépense.", 400);
    }
    const amountCents = amountInCents(form.get("amount"), 1);
    const ref = budgetRef(db, session);
    const entry = ref.collection("expenses").doc(id);
    if ((await entry.get()).exists) return sessionJson({ ok: true });
    const file = await saveSessionFile(form.get("file"), "session-budget-receipts/" + session.id);
    await recordSessionFile(entry, file, () => db.runTransaction(async (transaction) => {
      const [budget, existing] = await transaction.getAll(ref, entry);
      if (existing.exists) return false;
      if (!budget.data()?.posts?.some((post) => post.id === postId)) {
        throw sessionError("Ce poste n’est plus disponible. Actualisez le budget.", 409);
      }
      transaction.create(entry, {
        postId, label, date, amountCents, ...file, author: actor.name, authorUid: actor.uid,
        status: "submitted", createdAt: FieldValue.serverTimestamp(),
      });
      return true;
    }));
    return sessionJson({ ok: true }, 201);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
