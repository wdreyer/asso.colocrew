// Cap Océan Surf 2027 : chaque session à 20 enfants et 3 adultes (1 direction + 2 animateurs).
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre le plan.
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const PLAN_ID = "production-cap-ocean-surf-2027";
const CHILDREN = 20;
const DIRECTORS = 1;
const ANIMATORS = 2;

const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const db = getFirestore(initializeApp({
  projectId: "colocrew-5edf9",
  credential: credentials ? cert(JSON.parse(credentials)) : applicationDefault(),
}));

const ref = db.collection("production_plans").doc(PLAN_ID);
const snapshot = await ref.get();
if (!snapshot.exists) {
  console.error(`Plan ${PLAN_ID} introuvable.`);
  process.exit(1);
}
const { updatedAt: _updatedAt, ...plan } = snapshot.data();

const nextPlan = {
  ...plan,
  childCount: CHILDREN,
  maxChildren: CHILDREN,
  directorCount: DIRECTORS,
  animatorCount: ANIMATORS,
  animatorStaffingMode: "manual",
  sessions: (plan.sessions || []).map((session) => ({ ...session, childCount: CHILDREN })),
  revision: (Number(plan.revision) || 0) + 1,
};

const describe = (source) => (source.sessions || []).map((session, index) => {
  const budget = computeProductionSession(source, session);
  return {
    session: `S${index + 1}`,
    enfants: budget.childCount,
    adultes: budget.staffCount,
    depenses: budget.allExpenseRows.map((line) => `${line.label} : ${currency(line.total)}${line.formula ? ` (${line.formula})` : ""}`),
    depensesTotales: currency(budget.totalExpenses),
    prixDEquilibreParEnfant: currency(budget.breakEvenPrice),
    prixDeVenteParEnfant: currency(source.pricePerChild),
    marge: currency(budget.margin),
  };
});

console.log(JSON.stringify({
  mode: shouldApply ? "apply" : "dry-run",
  encadrementAvant: { directorCount: plan.directorCount, animatorCount: plan.animatorCount, mode: plan.animatorStaffingMode, maxChildren: plan.maxChildren },
  avant: describe(plan),
  apres: describe(nextPlan),
}, null, 2));

if (shouldApply) {
  await ref.set({ ...nextPlan, updatedAt: FieldValue.serverTimestamp() });
  console.log("\nPlan Cap Océan Surf 2027 enregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
