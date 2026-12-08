import { FieldValue } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { isOperationId } from "@/src/lib/serverSessionFiles";
import {
  bankSummary, displayReport, EXPENSE_REPORTS, historyEntry, memberSessions, requireExpenseActor, STAFF_BANK_DETAILS,
} from "@/src/lib/serverExpenseReports";

const byRecent = (left, right) => String(right.submittedAt || right.createdAt || "").localeCompare(String(left.submittedAt || left.createdAt || ""));

export async function GET(request) {
  try {
    const actor = await requireExpenseActor(request);
    const { db } = actor;
    const reports = db.collection(EXPENSE_REPORTS);

    if (actor.office) {
      // Le bureau voit toutes les fiches envoyées ; les brouillons restent privés.
      const snapshot = await reports.where("status", "in", ["submitted", "direction_approved", "rejected", "approved", "paid"]).get();
      const list = snapshot.docs.map(displayReport).sort(byRecent);
      const memberIds = [...new Set(list.map((report) => report.memberId).filter(Boolean))];
      const banks = memberIds.length ? await db.getAll(...memberIds.map((id) => db.collection(STAFF_BANK_DETAILS).doc(id)), { fieldMask: ["iban"] }) : [];
      return sessionJson({
        reports: list,
        bankReady: Object.fromEntries(banks.map((entry) => [entry.id, Boolean(entry.data()?.iban)])),
      });
    }

    const { all, directed } = await memberSessions(db, actor.memberId);
    const directedIds = [...directed];
    const [mine, bank, ...team] = await Promise.all([
      reports.where("memberId", "==", actor.memberId).get(),
      db.collection(STAFF_BANK_DETAILS).doc(actor.memberId).get(),
      // `in` accepte 30 valeurs au plus.
      ...Array.from({ length: Math.ceil(directedIds.length / 30) }, (_, index) =>
        reports.where("sessionId", "in", directedIds.slice(index * 30, index * 30 + 30)).get()),
    ]);
    const teamReports = team.flatMap((snapshot) => snapshot.docs.map(displayReport))
      .filter((report) => report.memberId !== actor.memberId && report.status !== "draft")
      .sort(byRecent);
    const thisYear = new Date().getFullYear();
    return sessionJson({
      reports: mine.docs.map(displayReport).sort(byRecent),
      teamReports,
      bank: bankSummary(bank),
      // Séjours proposés pour une nouvelle fiche : ceux de la saison en cours et de la précédente.
      sessions: [...all.values()].filter((session) => Number(session.season) >= thisYear - 1)
        .sort((left, right) => right.startDate.localeCompare(left.startDate))
        .map((session) => ({ id: session.id, label: session.sejourName + " · " + session.label, directed: directed.has(session.id) })),
    });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request) {
  try {
    const actor = await requireExpenseActor(request);
    if (actor.office) throw sessionError("Les fiches de frais se créent depuis l’espace équipe.", 403);
    const { db } = actor;
    const body = await request.json().catch(() => null);
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    const title = typeof body?.title === "string" ? body.title.trim().replace(/\s+/g, " ") : "";
    if (!isOperationId(body?.id) || title.length > 100 || (!sessionId && !title)) {
      throw sessionError("Choisissez un séjour, ou donnez un intitulé à une fiche hors séjour.", 400);
    }
    let session = null;
    if (sessionId) {
      session = (await memberSessions(db, actor.memberId)).all.get(sessionId);
      if (!session) throw sessionError("Ce séjour ne fait pas partie de vos affectations.", 403);
    }
    const member = await db.collection(COLLECTIONS.STAFF_MEMBERS).doc(actor.memberId).get();
    const memberName = [member.get("firstName"), member.get("lastName")].filter(Boolean).join(" ") || actor.name;
    const ref = db.collection(EXPENSE_REPORTS).doc(body.id);
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(ref);
      if (existing.exists) {
        if (existing.get("memberId") !== actor.memberId) throw sessionError("Cette référence est déjà utilisée.", 409);
        return;
      }
      transaction.create(ref, {
        memberId: actor.memberId, memberName, authorUid: actor.uid,
        sessionId, sessionLabel: session ? session.sejourName + " · " + session.label : "",
        season: session?.season || String(new Date().getFullYear()),
        title, status: "draft", lines: [], totalCents: 0, needsDirection: false,
        history: [historyEntry(actor, "created")],
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return sessionJson({ ok: true, id: body.id }, 201);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
