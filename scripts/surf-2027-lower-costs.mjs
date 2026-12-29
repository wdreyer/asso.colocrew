// Séjours surf 2027 (MCSC Origine et Cap Océan Surf) :
//  - salaire net des directeurs à 80 € par jour ;
//  - nourriture en gestion libre à 11 € par personne et par jour (Cap Océan est en pension complète : sans objet) ;
//  - pédagogie et petit matériel à 15 € par personne.
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre.
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const PLAN_IDS = ["production-1789727909725", "production-cap-ocean-surf-2027"];
const DIRECTOR_NET_DAY = 80;
const MEAL_COST = 11;
const PEDAGOGY_PER_PERSON = 15;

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

const next = current.map((plan) => ({
  ...plan,
  directorNetDay: DIRECTOR_NET_DAY,
  ...(plan.mealPlan === "autogestion" ? { mealCostPerPerson: MEAL_COST } : {}),
  expenses: plan.expenses.map((line) => (
    /^p[ée]dagogie/i.test(line.label || "") ? { ...line, unitAmount: PEDAGOGY_PER_PERSON } : line
  )),
  revision: (Number(plan.revision) || 0) + 1,
}));

const summary = (list) => {
  const budgets = list.flatMap((plan) => plan.sessions.map((session) => computeProductionSession(plan, session)));
  const children = budgets.reduce((sum, budget) => sum + budget.childCount, 0);
  const expenses = budgets.reduce((sum, budget) => sum + budget.totalExpenses, 0);
  const margin = budgets.reduce((sum, budget) => sum + budget.margin, 0);
  return {
    plans: list.map((plan) => {
      const budget = computeProductionSession(plan, plan.sessions[0]);
      const line = (pattern) => budget.allExpenseRows.find((row) => pattern.test(row.label));
      return {
        plan: plan.name,
        sessions: plan.sessions.length,
        parSession: {
          salaires: currency(budget.rhCost),
          nourriture: currency(line(/^Nourriture/)?.total),
          pedagogie: currency(line(/^P[ée]dagogie/i)?.total),
          depenses: currency(budget.totalExpenses),
          marge: currency(budget.margin),
        },
      };
    }),
    depensesTotales: currency(expenses),
    margeTotaleAuPrixActuel: currency(margin),
    prixPour15000: currency(Math.ceil((expenses + 15000) / children)),
    prixPour10000: currency(Math.ceil((expenses + 10000) / children)),
  };
};

console.log(JSON.stringify({ mode: shouldApply ? "apply" : "dry-run", avant: summary(current), apres: summary(next) }, null, 2));

if (shouldApply) {
  const batch = db.batch();
  next.forEach((plan) => batch.set(plans.doc(plan.id), { ...plan, updatedAt: FieldValue.serverTimestamp() }));
  await batch.commit();
  console.log("\nEnregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
