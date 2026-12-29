// Séjours surf 2027 :
//  - Hendaye Surf camp est retiré de Production (comme le bouton « Supprimer » du tableau de bord) ;
//  - Cap Océan Surf passe à 35 enfants par session, encadrés par 1 direction + 4 animateurs ;
//  - MCSC Origine et Cap Océan Surf reçoivent un même prix de vente, calculé pour une marge totale de 15 000 €
//    sur leurs 5 sessions, arrondi à l'euro supérieur.
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre.
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

const shouldApply = process.argv.includes("--apply");
const TARGET_MARGIN = 15000;
const HENDAYE_ID = "production-1789728760032";
const MCSC_ID = "production-1789727909725";
const CAP_OCEAN_ID = "production-cap-ocean-surf-2027";
const CAP_OCEAN_CHILDREN = 35;

const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const db = getFirestore(initializeApp({
  projectId: "colocrew-5edf9",
  credential: credentials ? cert(JSON.parse(credentials)) : applicationDefault(),
}));
const plans = db.collection("production_plans");

async function load(id) {
  const snapshot = await plans.doc(id).get();
  if (!snapshot.exists) throw new Error(`Plan ${id} introuvable.`);
  const { updatedAt: _updatedAt, ...plan } = snapshot.data();
  return { ...plan, id };
}

const [hendaye, mcsc, capOcean] = await Promise.all([load(HENDAYE_ID), load(MCSC_ID), load(CAP_OCEAN_ID)]);
const bump = (plan) => (Number(plan.revision) || 0) + 1;

const nextCapOcean = {
  ...capOcean,
  childCount: CAP_OCEAN_CHILDREN,
  maxChildren: CAP_OCEAN_CHILDREN,
  directorCount: 1,
  animatorCount: 4,
  animatorStaffingMode: "manual",
  sessions: capOcean.sessions.map((session) => ({ ...session, childCount: CAP_OCEAN_CHILDREN })),
};

const sessionsOf = (plan) => plan.sessions.map((session) => computeProductionSession(plan, session));
const totals = [mcsc, nextCapOcean].flatMap(sessionsOf).reduce(
  (sum, budget) => ({ children: sum.children + budget.childCount, expenses: sum.expenses + budget.totalExpenses }),
  { children: 0, expenses: 0 },
);
const exactPrice = (totals.expenses + TARGET_MARGIN) / totals.children;
const price = Math.ceil(exactPrice);

const priced = [mcsc, nextCapOcean].map((plan) => ({ ...plan, pricePerChild: price, revision: bump(plan) }));
const report = priced.map((plan) => ({
  plan: plan.name,
  sessions: sessionsOf(plan).map((budget, index) => ({
    session: `S${index + 1}`,
    dates: `${plan.sessions[index].startDate} → ${plan.sessions[index].endDate}`,
    enfants: budget.childCount,
    adultes: budget.staffCount,
    depenses: currency(budget.totalExpenses),
    recettes: currency(budget.revenue),
    marge: currency(budget.margin),
  })),
  ancienPrix: currency(plan.id === MCSC_ID ? mcsc.pricePerChild : capOcean.pricePerChild),
  prixDuCatalogue: plan.catalogPricePerChild ?? null,
}));
const totalMargin = priced.flatMap(sessionsOf).reduce((sum, budget) => sum + budget.margin, 0);

console.log(JSON.stringify({
  mode: shouldApply ? "apply" : "dry-run",
  retire: `${hendaye.name}${hendaye.removedFromProduction ? " (déjà retiré)" : ""}`,
  enfants: totals.children,
  depenses: currency(totals.expenses),
  prixExact: currency(exactPrice),
  prixRetenu: currency(price),
  margeTotale: currency(totalMargin),
  plans: report,
}, null, 2));

if (shouldApply) {
  const batch = db.batch();
  if (!hendaye.removedFromProduction) {
    batch.set(plans.doc(HENDAYE_ID), { ...hendaye, removedFromProduction: true, revision: bump(hendaye), updatedAt: FieldValue.serverTimestamp() });
  }
  priced.forEach((plan) => batch.set(plans.doc(plan.id), { ...plan, updatedAt: FieldValue.serverTimestamp() }));
  await batch.commit();
  console.log("\nEnregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}
