// Cap Océan Surf 2027 : le surf passe d'un forfait par session à un prix par enfant, 4 séances par enfant.
// Prix de la séance repris du devis Cap Océan : 6 625 € pour 40 enfants × 5 séances = 33,125 € la séance.
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre le plan.
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const PLAN_ID = "production-cap-ocean-surf-2027";
const SURF_KEY = "surf-package";
const SESSION_PRICE = 6625 / 40 / 5;
const SESSIONS_PER_CHILD = 4;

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

const surfLine = {
  key: SURF_KEY,
  label: `Surf - ${SESSIONS_PER_CHILD} séances par enfant (${currency(SESSION_PRICE).replace(/\s/g, " ")} la séance)`,
  category: "Activités",
  unit: "perChild",
  quantity: 1,
  unitAmount: Math.round(SESSION_PRICE * SESSIONS_PER_CHILD * 100) / 100,
};
const expenses = (plan.expenses || []).some((line) => line.key === SURF_KEY)
  ? plan.expenses.map((line) => (line.key === SURF_KEY ? { ...line, ...surfLine } : line))
  : [...(plan.expenses || []), { ...surfLine, paidBy: "office" }];

const nextPlan = {
  ...plan,
  expenses,
  // Plus de montant de surf propre à une session : il suit le nombre d'enfants.
  sessions: (plan.sessions || []).map((session) => {
    const { [SURF_KEY]: _surf, ...expenseOverrides } = session.expenseOverrides || {};
    return { ...session, expenseOverrides };
  }),
  revision: (Number(plan.revision) || 0) + 1,
};

const describe = (source) => (source.sessions || []).map((session, index) => {
  const budget = computeProductionSession(source, session);
  const surf = budget.expenseRows.find((line) => line.key === SURF_KEY);
  return {
    session: `S${index + 1}`,
    enfants: budget.childCount,
    surf: `${currency(surf?.total)} (${surf?.formula || ""})`,
    depensesTotales: currency(budget.totalExpenses),
    prixDEquilibreParEnfant: currency(budget.breakEvenPrice),
    prixDeVenteParEnfant: currency(source.pricePerChild),
    marge: currency(budget.margin),
  };
});

console.log(JSON.stringify({ mode: shouldApply ? "apply" : "dry-run", avant: describe(plan), apres: describe(nextPlan) }, null, 2));

if (shouldApply) {
  await ref.set({ ...nextPlan, updatedAt: FieldValue.serverTimestamp() });
  console.log("\nPlan Cap Océan Surf 2027 enregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
