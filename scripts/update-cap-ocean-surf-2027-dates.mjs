// Cap Océan Surf 2027 : trois sessions de 9 jours / 8 nuits, hébergement en pension complète à 53 € par personne et par nuit.
// Sans argument : affiche les changements sans rien écrire. Avec --apply : enregistre le plan.
import fs from "node:fs";
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { computeProductionSession, currency } from "../src/lib/productionBudget.js";

loadEnv(".env.local");

const shouldApply = process.argv.includes("--apply");
const PLAN_ID = "production-cap-ocean-surf-2027";
const FULL_BOARD_PER_PERSON_NIGHT = 53;
const NEW_SESSIONS = [
  { startDate: "2027-07-31", endDate: "2027-08-08" },
  { startDate: "2027-08-09", endDate: "2027-08-17" },
  { startDate: "2027-08-18", endDate: "2027-08-26" },
];

const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const app = initializeApp({
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || "colocrew-5edf9",
  credential: credentials ? cert(JSON.parse(credentials)) : applicationDefault(),
});
const db = getFirestore(app);

const planRef = db.collection("production_plans").doc(PLAN_ID);
const planSnapshot = await planRef.get();
let plan = planSnapshot.exists ? { ...planSnapshot.data(), id: PLAN_ID } : null;
if (!plan) {
  // Plan encore rangé dans l'ancien document commun : il reçoit ici son propre document.
  const legacy = (await db.collection("accounting_reports").doc("colocrew-2026").get()).data()?.production;
  plan = (legacy?.plans || []).find((entry) => entry?.id === PLAN_ID) || null;
}
if (!plan) {
  console.error(`Plan ${PLAN_ID} introuvable.`);
  process.exit(1);
}
delete plan.updatedAt;

const currentSessions = Array.isArray(plan.sessions) ? plan.sessions : [];
const sessions = NEW_SESSIONS.map((dates, index) => {
  const { accommodation: _accommodation, ...expenseOverrides } = currentSessions[index]?.expenseOverrides || {};
  return {
    ...(currentSessions[index] || {}),
    ...dates,
    childCount: currentSessions[index]?.childCount ?? plan.childCount ?? null,
    expenseOverrides,
  };
});

// L'hébergement n'est plus un forfait par devis : il suit les nuits et l'effectif (enfants + équipe) de chaque session.
const expenses = (plan.expenses || []).map((line) => (
  line.key === "accommodation"
    ? { ...line, label: "Hébergement et pension complète", unit: "perPersonNight", quantity: 1, unitAmount: FULL_BOARD_PER_PERSON_NIGHT }
    : line
));
if (!expenses.some((line) => line.key === "accommodation")) {
  expenses.unshift({ key: "accommodation", label: "Hébergement et pension complète", category: "Hébergement", unit: "perPersonNight", quantity: 1, unitAmount: FULL_BOARD_PER_PERSON_NIGHT, paidBy: "office" });
}

const noteLine = `Dates 2027 mises à jour : S1 31/07 → 08/08, S2 09/08 → 17/08, S3 18/08 → 26/08 (9 jours / 8 nuits). Hébergement en pension complète : ${FULL_BOARD_PER_PERSON_NIGHT} € par personne et par nuit.`;
const notes = [String(plan.notes || "").split("\n").filter((line) => !line.startsWith("Dates 2027 mises à jour")).join("\n").trim(), noteLine]
  .filter(Boolean).join("\n");

const nextPlan = {
  ...plan,
  sessions,
  days: 9,
  nights: 8,
  expenses,
  notes,
  revision: (Number(plan.revision) || 0) + 1,
};

const describe = (source) => (source.sessions || []).map((session, index) => {
  const budget = computeProductionSession(source, session);
  const accommodation = budget.expenseRows.find((line) => line.key === "accommodation");
  return {
    session: `S${index + 1}`,
    dates: `${session.startDate} → ${session.endDate}`,
    enfants: budget.childCount,
    equipe: budget.staffCount,
    hebergement: `${currency(accommodation?.total)} (${accommodation?.formula || ""})`,
    depensesTotales: currency(budget.totalExpenses),
    prixDEquilibreParEnfant: currency(budget.breakEvenPrice),
    prixDeVenteParEnfant: currency(source.pricePerChild),
    marge: currency(budget.margin),
  };
});

console.log(JSON.stringify({ mode: shouldApply ? "apply" : "dry-run", plan: plan.name, avant: describe(plan), apres: describe(nextPlan) }, null, 2));

if (plan.linkedStayId) {
  const stay = await db.collection("sejours").doc(plan.linkedStayId).get();
  if (stay.exists) {
    const data = stay.data();
    console.log(`\nFiche séjour liée : ${data.title || data.name || stay.id}. Dates en ligne :`,
      JSON.stringify((data.dates || []).map((date) => ({ startDate: date.startDate, endDate: date.endDate, price: date.price }))));
    console.log("Modifier ses dates depuis la fiche du séjour dans le tableau de bord (les réservations suivent alors).");
  }
}

if (shouldApply) {
  await planRef.set({ ...nextPlan, updatedAt: FieldValue.serverTimestamp() });
  console.log("\nPlan Cap Océan Surf 2027 enregistré.");
} else {
  console.log("\nAucune écriture effectuée. Relancer avec --apply pour enregistrer.");
}

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
}
