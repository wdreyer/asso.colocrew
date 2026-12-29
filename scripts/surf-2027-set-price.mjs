// Séjours surf 2027 (MCSC Origine et Cap Océan Surf) : même prix de vente par enfant.
// Usage : node scripts/surf-2027-set-price.mjs 950 [--apply]
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const price = Number(process.argv.slice(2).find((arg) => !arg.startsWith("--")));
if (!Number.isFinite(price) || price <= 0) {
  console.error("Indiquer le prix par enfant, par exemple : node scripts/surf-2027-set-price.mjs 950");
  process.exit(1);
}
const PLAN_IDS = ["production-1789727909725", "production-cap-ocean-surf-2027"];

const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const db = getFirestore(initializeApp({
  projectId: "colocrew-5edf9",
  credential: credentials ? cert(JSON.parse(credentials)) : applicationDefault(),
}));
const plans = db.collection("production_plans");
const current = await Promise.all(PLAN_IDS.map(async (id) => {
  const snapshot = await plans.doc(id).get();
  if (!snapshot.exists) throw new Error(`Plan ${id} introuvable.`);
  const { updatedAt: _updatedAt, ...plan } = snapshot.data();
  return { ...plan, id };
}));
const next = current.map((plan) => ({ ...plan, pricePerChild: price, revision: (Number(plan.revision) || 0) + 1 }));

const summary = (list) => ({
  plans: list.map((plan) => {
    const budgets = plan.sessions.map((session) => computeProductionSession(plan, session));
    return {
      plan: plan.name,
      prix: currency(plan.pricePerChild),
      sessions: budgets.length,
      margeParSession: budgets.map((budget) => currency(budget.margin)),
      margeTotale: currency(budgets.reduce((sum, budget) => sum + budget.margin, 0)),
    };
  }),
  margeTotale: currency(list.flatMap((plan) => plan.sessions.map((session) => computeProductionSession(plan, session).margin)).reduce((a, b) => a + b, 0)),
});

console.log(JSON.stringify({ mode: shouldApply ? "apply" : "dry-run", avant: summary(current), apres: summary(next) }, null, 2));

if (shouldApply) {
  const batch = db.batch();
  next.forEach((plan) => batch.set(plans.doc(plan.id), { ...plan, updatedAt: FieldValue.serverTimestamp() }));
  await batch.commit();
  console.log("\nEnregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
