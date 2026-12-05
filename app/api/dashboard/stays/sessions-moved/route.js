import { FieldValue } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { PRODUCTION_PLANS } from "@/src/lib/productionPlansStore";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { sessionIdOf } from "@/src/lib/sessionCatalog";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function day(value) {
  return String(value || "").slice(0, 10);
}

/**
 * PATCH /api/dashboard/stays/sessions-moved — after a séjour's session dates changed in its fiche.
 * The session keeps its identifier; the copies of its dates follow:
 *   - the reservations of the session (`sejour.startDate`, `sejour.endDate`), so emails, convocations
 *     and lists show the new dates. Older files that only had the start date get the identifier too;
 *   - the sessions of the linked production plan, so its budget keeps matching.
 * Staff contracts and convoys keep their own dates: they are agreed with people and are reviewed by hand.
 *
 * Body: { stayId, moves: [{ sessionId, previousStartDate }] }
 */
export async function PATCH(request) {
  try {
    await requireDashboardSection(request, ["stays"]);
    const body = (await request.json().catch(() => null)) || {};
    const stayId = String(body.stayId || "");
    if (!/^[^/\\]{1,180}$/.test(stayId)) throw sessionError("Séjour introuvable.", 400);
    const moves = (Array.isArray(body.moves) ? body.moves : []).slice(0, 50)
      .map((move) => ({ sessionId: String(move?.sessionId || ""), previousStartDate: day(move?.previousStartDate) }))
      .filter((move) => move.sessionId && DAY.test(move.previousStartDate));
    if (!moves.length) return sessionJson({ ok: true, reservations: 0, plans: 0 });

    const db = adminDb();
    const stay = await db.collection(COLLECTIONS.SEJOURS).doc(stayId).get();
    if (!stay.exists) throw sessionError("Séjour introuvable.", 404);
    const dates = Array.isArray(stay.data().dates) ? stay.data().dates : [];

    const reservations = db.collection(COLLECTIONS.RESERVATIONS);
    const writes = [];
    const planMoves = [];
    for (const move of moves) {
      const entry = dates.find((date) => sessionIdOf(stayId, date) === move.sessionId);
      if (!entry) continue;
      const startDate = day(entry.startDate);
      const endDate = day(entry.endDate);
      if (!DAY.test(startDate) || !DAY.test(endDate)) continue;
      planMoves.push({ ...move, startDate, endDate });

      const [linked, older] = await Promise.all([
        reservations.where("sejour.sessionId", "==", move.sessionId).get(),
        reservations.where("sejour.id", "==", stayId).get(),
      ]);
      const seen = new Set();
      const update = (snapshot, extra = {}) => {
        if (seen.has(snapshot.id)) return;
        seen.add(snapshot.id);
        const data = snapshot.data();
        writes.push([snapshot.ref, {
          "sejour.startDate": startDate,
          "sejour.endDate": endDate,
          ...(data.sejourStartDate ? { sejourStartDate: startDate } : {}),
          ...(data.sejourEndDate ? { sejourEndDate: endDate } : {}),
          ...extra,
          updatedAt: FieldValue.serverTimestamp(),
        }]);
      };
      linked.docs.forEach((snapshot) => update(snapshot));
      older.docs
        .filter((snapshot) => !snapshot.data().sejour?.sessionId && day(snapshot.data().sejour?.startDate) === move.previousStartDate)
        .forEach((snapshot) => update(snapshot, { "sejour.sessionId": move.sessionId }));
    }

    let plans = 0;
    if (planMoves.length) {
      // Plans liés, y compris ceux encore rangés dans l'ancien document commun : ils reçoivent ici leur document.
      const linkedPlans = (await loadProductionPlans(db)).filter((plan) => plan.linkedStayId === stayId);
      for (const plan of linkedPlans) {
        let changed = false;
        const sessions = (Array.isArray(plan.sessions) ? plan.sessions : []).map((session) => {
          const move = planMoves.find((item) => day(session?.startDate) === item.previousStartDate);
          if (!move) return session;
          changed = true;
          return { ...session, startDate: move.startDate, endDate: move.endDate };
        });
        if (!changed) continue;
        plans += 1;
        writes.push([db.collection(PRODUCTION_PLANS).doc(plan.id), { ...plan, sessions, revision: (Number(plan.revision) || 0) + 1, updatedAt: FieldValue.serverTimestamp() }, "set"]);
      }
    }

    for (let index = 0; index < writes.length; index += 400) {
      const batch = db.batch();
      writes.slice(index, index + 400).forEach(([ref, fields, mode]) => (mode === "set" ? batch.set(ref, fields) : batch.update(ref, fields)));
      await batch.commit();
    }
    return sessionJson({ ok: true, reservations: writes.length - plans, plans });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
