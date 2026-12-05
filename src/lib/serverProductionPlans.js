import { LEGACY_PRODUCTION_DOC, PRODUCTION_PLANS, mergeLegacyPlans, planFromDocument } from "./productionPlansStore";

/** Tous les plans de production, côté serveur (Admin SDK). */
export async function loadProductionPlans(db) {
  const [snapshot, legacy] = await Promise.all([
    db.collection(PRODUCTION_PLANS).get(),
    db.collection(LEGACY_PRODUCTION_DOC.collection).doc(LEGACY_PRODUCTION_DOC.id).get(),
  ]);
  const plans = snapshot.docs.map((entry) => planFromDocument(entry.id, entry.data()));
  return mergeLegacyPlans(plans, legacy.data()?.production);
}

/** Un plan, lu dans une transaction : son document, sinon l'ancien document commun. */
export async function getProductionPlan(transaction, db, planId) {
  const ref = db.collection(PRODUCTION_PLANS).doc(planId);
  const snapshot = await transaction.get(ref);
  if (snapshot.exists) return { ref, plan: planFromDocument(planId, snapshot.data()) };
  const legacy = (await transaction.get(db.collection(LEGACY_PRODUCTION_DOC.collection).doc(LEGACY_PRODUCTION_DOC.id))).data()?.production;
  const plan = mergeLegacyPlans([], legacy).find((entry) => entry.id === planId) || null;
  return { ref, plan };
}
