// MCSC Origine 2027 : hébergement du gîte selon le devis, 15 963,40 € pour les 2 sessions, soit 7 981,70 € par session.
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre.
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const MCSC_ID = "production-1789727909725";
const CAP_OCEAN_ID = "production-cap-ocean-surf-2027";
const ACCOMMODATION_PER_SESSION = Math.round((15963.4 / 2) * 100) / 100;

const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const db = getFirestore(initializeApp({
  projectId: "colocrew-5edf9",
  credential: credentials ? cert(JSON.parse(credentials)) : applicationDefault(),
}));
const plans = db.collection("production_plans");
const load = async (id) => {
  const snapshot = await plans.doc(id).get();
  if (!snapshot.exists) throw new Error(`Plan ${id} introuvable.`);
  const { updatedAt: _updatedAt, ...plan } = snapshot.data();
  return { ...plan, id };
};
const [mcsc, capOcean] = await Promise.all([load(MCSC_ID), load(CAP_OCEAN_ID)]);

const nextMcsc = {
  ...mcsc,
  expenses: mcsc.expenses.map((line) => (line.key === "accommodation" ? { ...line, unit: "fixed", quantity: 1, unitAmount: ACCOMMODATION_PER_SESSION } : line)),
  // Un montant propre à une session l'emporterait sur la ligne du plan.
  sessions: mcsc.sessions.map((session) => {
    const { accommodation: _accommodation, ...expenseOverrides } = session.expenseOverrides || {};
    return { ...session, expenseOverrides };
  }),
  revision: (Number(mcsc.revision) || 0) + 1,
};

const summary = (list) => {
  const budgets = list.flatMap((plan) => plan.sessions.map((session) => computeProductionSession(plan, session)));
  const children = budgets.reduce((sum, budget) => sum + budget.childCount, 0);
  const expenses = budgets.reduce((sum, budget) => sum + budget.totalExpenses, 0);
  const mcscBudget = computeProductionSession(list[0], list[0].sessions[0]);
  return {
    hebergementMcscParSession: currency(mcscBudget.expenseRows.find((line) => line.key === "accommodation")?.total),
    depensesTotales: currency(expenses),
    margeTotaleAuPrixActuel: currency(budgets.reduce((sum, budget) => sum + budget.margin, 0)),
    prixPour15000: currency(Math.ceil((expenses + 15000) / children)),
    prixPour10000: currency(Math.ceil((expenses + 10000) / children)),
  };
};

console.log(JSON.stringify({ mode: shouldApply ? "apply" : "dry-run", avant: summary([mcsc, capOcean]), apres: summary([nextMcsc, capOcean]) }, null, 2));

if (shouldApply) {
  await plans.doc(MCSC_ID).set({ ...nextMcsc, updatedAt: FieldValue.serverTimestamp() });
  console.log("\nEnregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
