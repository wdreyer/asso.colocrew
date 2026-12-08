import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { downloadSessionFile, isOperationId, readSessionForm, saveSessionFile } from "@/src/lib/serverSessionFiles";
import { sessionBudgetRef } from "@/src/lib/serverBudgetProjection";
import { budgetPostPayer } from "@/src/lib/sessionOperations";
import {
  EDITABLE_REPORT, EXPENSE_NATURES, MAX_REPORT_LINES, natureLabel, OFFICE_REVIEWABLE, PAYMENT_METHODS, reportTotal,
} from "@/src/lib/expenseReports";
import {
  bankSummary, discardFiles, displayReport, EXPENSE_REPORTS, historyEntry, memberSessions, requireExpenseActor, STAFF_BANK_DETAILS,
} from "@/src/lib/serverExpenseReports";

const notFound = () => sessionError("Fiche de frais introuvable.", 404);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T12:00:00Z").toISOString().startsWith(value);

function amountInCents(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(text)) throw sessionError("Saisissez un montant valide en euros.", 400);
  const cents = Math.round(Number(text) * 100);
  if (cents < 1) throw sessionError("Le montant doit être supérieur à zéro.", 400);
  return cents;
}

/** Fiche demandée et rôle de l'appelant : le membre qui l'a créée, la direction du séjour ou le siège. */
async function openReport(actor, reportId) {
  if (!isOperationId(reportId)) throw notFound();
  const ref = actor.db.collection(EXPENSE_REPORTS).doc(reportId);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw notFound();
  const data = snapshot.data();
  if (actor.office) {
    if (data.status === "draft") throw notFound();
    return { ref, snapshot, data, role: "office" };
  }
  if (data.memberId === actor.memberId) return { ref, snapshot, data, role: "owner" };
  // La direction ne voit une fiche de son séjour qu'une fois envoyée : le brouillon reste privé.
  if (data.sessionId && data.status !== "draft" && (await memberSessions(actor.db, actor.memberId)).directed.has(data.sessionId)) {
    return { ref, snapshot, data, role: "director" };
  }
  throw notFound();
}

async function budgetPosts(db, sessionId) {
  if (!sessionId) return [];
  const budget = await sessionBudgetRef(db, { id: sessionId }).get();
  return (budget.data()?.posts || []).map(({ id, label, paidBy }) => ({ id, label, payer: budgetPostPayer({ paidBy }) }));
}

export async function GET(request, { params }) {
  try {
    const actor = await requireExpenseActor(request);
    const { reportId } = await params;
    const { data, snapshot, role } = await openReport(actor, reportId);
    const lineId = new URL(request.url).searchParams.get("justificatif");
    if (lineId !== null) {
      const line = (data.lines || []).find((item) => item.id === lineId);
      if (!line?.storagePath) throw sessionError("Justificatif introuvable.", 404);
      return await downloadSessionFile(line);
    }
    const office = role === "office";
    const [bank, posts] = office
      ? await Promise.all([actor.db.collection(STAFF_BANK_DETAILS).doc(data.memberId).get(), budgetPosts(actor.db, data.sessionId)])
      : [null, []];
    return sessionJson({ report: displayReport(snapshot), role, ...(office ? { bank: bankSummary(bank, true), posts } : {}) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

/** Ajout d'une dépense (avec son justificatif) par le membre, tant que la fiche est modifiable. */
export async function POST(request, { params }) {
  try {
    const actor = await requireExpenseActor(request);
    const { reportId } = await params;
    const { ref, data, role } = await openReport(actor, reportId);
    if (role !== "owner" || !EDITABLE_REPORT.has(data.status)) throw sessionError("Cette fiche n’est plus modifiable.", 409);
    const form = await readSessionForm(request);
    const id = form.get("lineId");
    const date = String(form.get("date") || "");
    const nature = String(form.get("nature") || "");
    const label = String(form.get("label") || "").trim().replace(/\s+/g, " ");
    if (!isOperationId(id) || !isDate(date) || !EXPENSE_NATURES.some((item) => item.key === nature) || label.length > 140) {
      throw sessionError("Renseignez la date, la nature et le montant de la dépense.", 400);
    }
    const amountCents = amountInCents(form.get("amount"));
    if ((data.lines || []).length >= MAX_REPORT_LINES) throw sessionError("Une fiche compte au plus " + MAX_REPORT_LINES + " dépenses.", 409);
    const file = await saveSessionFile(form.get("file"), "expense-reports/" + reportId);
    const line = { id, date, nature, label: label || natureLabel(nature), amountCents, ...file };
    try {
      const added = await actor.db.runTransaction(async (transaction) => {
        const current = (await transaction.get(ref)).data();
        if (!current || current.memberId !== actor.memberId || !EDITABLE_REPORT.has(current.status)) {
          throw sessionError("Cette fiche n’est plus modifiable.", 409);
        }
        if ((current.lines || []).some((item) => item.id === id)) return false;
        if ((current.lines || []).length >= MAX_REPORT_LINES) throw sessionError("Une fiche compte au plus " + MAX_REPORT_LINES + " dépenses.", 409);
        const lines = [...(current.lines || []), line].sort((left, right) => left.date.localeCompare(right.date));
        transaction.update(ref, { lines, totalCents: reportTotal(lines), updatedAt: FieldValue.serverTimestamp() });
        return true;
      });
      if (!added) await discardFiles([file.storagePath]);
    } catch (error) {
      // Issue incertaine : on ne supprime le fichier que si la ligne n'a pas été enregistrée.
      const saved = (await ref.get().catch(() => null))?.data()?.lines?.some((item) => item.storagePath === file.storagePath);
      if (!saved) {
        await discardFiles([file.storagePath]);
        throw error;
      }
    }
    return sessionJson({ ok: true }, 201);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const actor = await requireExpenseActor(request);
    const { reportId } = await params;
    const { ref, data, role } = await openReport(actor, reportId);
    const body = await request.json().catch(() => null);
    const action = body?.action;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (note.length > 300) throw sessionError("Le motif est limité à 300 caractères.", 400);
    const { db } = actor;
    let removed = [];

    // Chaque action relit la fiche dans une transaction : deux personnes ne peuvent pas la faire avancer en même temps.
    const step = (allowed, statuses, apply) => db.runTransaction(async (transaction) => {
      if (!allowed) throw sessionError("Cette action ne vous est pas ouverte sur cette fiche.", 403);
      const current = (await transaction.get(ref)).data();
      if (!current || !statuses.has(current.status)) throw sessionError("La fiche a changé entre-temps. Actualisez la page.", 409);
      const patch = await apply(current, transaction);
      transaction.update(ref, { ...patch, updatedAt: FieldValue.serverTimestamp() });
    });
    const push = (current, entry) => [...(current.history || []), entry].slice(-50);

    if (action === "removeLine") {
      await step(role === "owner", EDITABLE_REPORT, (current) => {
        const line = (current.lines || []).find((item) => item.id === body.lineId);
        if (!line) throw sessionError("Dépense introuvable.", 404);
        removed = [line.storagePath];
        const lines = current.lines.filter((item) => item.id !== body.lineId);
        return { lines, totalCents: reportTotal(lines) };
      });
    } else if (action === "rename") {
      const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ") : "";
      if (title.length > 100 || (!data.sessionId && !title)) throw sessionError("Donnez un intitulé à la fiche.", 400);
      await step(role === "owner", EDITABLE_REPORT, () => ({ title }));
    } else if (action === "submit") {
      // La direction qui envoie sa propre fiche, ou une fiche hors séjour, passe directement au siège.
      const needsDirection = Boolean(data.sessionId) && !(await memberSessions(db, actor.memberId)).directed.has(data.sessionId);
      await step(role === "owner", EDITABLE_REPORT, (current) => {
        if (!(current.lines || []).length) throw sessionError("Ajoutez au moins une dépense avant d’envoyer la fiche.", 400);
        return {
          status: needsDirection ? "submitted" : "direction_approved", needsDirection,
          submittedAt: FieldValue.serverTimestamp(),
          history: push(current, historyEntry(actor, "submitted")),
        };
      });
    } else if (action === "directionApprove" || action === "directionReject") {
      const approve = action === "directionApprove";
      if (!approve && !note) throw sessionError("Indiquez ce qu’il faut corriger.", 400);
      await step(role === "director", new Set(["submitted"]), (current) => ({
        status: approve ? "direction_approved" : "rejected",
        history: push(current, historyEntry(actor, approve ? "direction_approved" : "direction_rejected", note)),
      }));
    } else if (action === "reject") {
      if (!note) throw sessionError("Indiquez ce qu’il faut corriger.", 400);
      await step(role === "office", OFFICE_REVIEWABLE, (current) => ({
        status: "rejected", history: push(current, historyEntry(actor, "rejected", note)),
      }));
    } else if (action === "approve") {
      // Chaque dépense d'un séjour peut être imputée à un poste de son budget : elle y compte alors comme validée.
      const chosen = body.posts && typeof body.posts === "object" ? body.posts : {};
      const budgetRef = data.sessionId ? sessionBudgetRef(db, { id: data.sessionId }) : null;
      await step(role === "office", OFFICE_REVIEWABLE, async (current, transaction) => {
        const posts = budgetRef ? (await transaction.get(budgetRef)).data()?.posts || [] : [];
        const lines = (current.lines || []).map((line) => {
          const postId = typeof chosen[line.id] === "string" ? chosen[line.id] : "";
          if (!postId || !budgetRef) return line;
          const post = posts.find((item) => item.id === postId);
          if (!post) throw sessionError("Un poste choisi n’existe plus dans le budget du séjour. Actualisez la page.", 409);
          const expenseId = randomUUID();
          transaction.create(budgetRef.collection("expenses").doc(expenseId), {
            postId, paidBy: budgetPostPayer(post), label: line.label, date: line.date, amountCents: line.amountCents,
            storagePath: line.storagePath, fileName: line.fileName, contentType: line.contentType,
            spentBy: current.memberName, author: actor.name, authorUid: actor.uid, enteredBy: "office",
            status: "validated", reportId, reportLineId: line.id, createdAt: FieldValue.serverTimestamp(),
          });
          return { ...line, postId, expenseId };
        });
        return { status: "approved", lines, approvedBy: actor.name, history: push(current, historyEntry(actor, "approved", note)) };
      });
    } else if (action === "markPaid") {
      const method = Object.hasOwn(PAYMENT_METHODS, body.method || "") ? body.method : "";
      const paidDate = typeof body.date === "string" ? body.date : "";
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      if (!method || !isDate(paidDate)) throw sessionError("Indiquez le moyen et la date du remboursement.", 400);
      await step(role === "office", new Set(["approved"]), (current) => ({
        status: "paid", paidMethod: method, paidDate, paidReference: reference,
        history: push(current, historyEntry(actor, "paid", PAYMENT_METHODS[method] + (reference ? " · " + reference : ""))),
      }));
    } else {
      throw sessionError("Action inconnue.", 400);
    }
    await discardFiles(removed);
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

/** Le membre peut supprimer une fiche jamais validée (brouillon ou à corriger), avec ses justificatifs. */
export async function DELETE(request, { params }) {
  try {
    const actor = await requireExpenseActor(request);
    const { reportId } = await params;
    const { ref, role } = await openReport(actor, reportId);
    if (role !== "owner") throw sessionError("Seule la personne qui a créé la fiche peut la supprimer.", 403);
    const paths = await actor.db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data();
      if (!current || !EDITABLE_REPORT.has(current.status)) throw sessionError("Cette fiche n’est plus supprimable.", 409);
      transaction.delete(ref);
      return (current.lines || []).map((line) => line.storagePath);
    });
    await discardFiles(paths);
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
