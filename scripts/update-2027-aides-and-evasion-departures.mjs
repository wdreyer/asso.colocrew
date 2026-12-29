// 1. Ski Camp Évasion (zones A et C) : retire le départ de Marseille (zone B).
// 2. Page /aide-financement : version 2027 (aide CAF 200–500 € par séjour, séjours d'été de 10 jours).
// Sans --apply : affiche seulement ce qui changerait.
import fs from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const shouldApply = process.argv.includes("--apply");
const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
if (!keyFile) throw new Error("FIREBASE_SERVICE_ACCOUNT_FILE manquant.");
const db = getFirestore(initializeApp({ projectId: "colocrew-5edf9", credential: cert(JSON.parse(fs.readFileSync(keyFile, "utf8"))) }));

const SEJOUR_ID = "mF96gojyZRwPOmmc2DYA";
const AIDE_PAGE_ID = "Mm6QCGr0Jw6KC1BGBJ72";

// --- 1. Départ de Marseille ---
const sejourRef = db.collection("sejours").doc(SEJOUR_ID);
const sejour = (await sejourRef.get()).data();
if (!sejour) throw new Error("Séjour introuvable.");
const stations = sejour.stations || [];
const keptStations = stations.filter((station) => station.name !== "Marseille");
console.log(`Départs : ${stations.map((s) => s.name).join(", ")}`);
console.log(`     → ${keptStations.map((s) => s.name).join(", ")}`);
if (keptStations.length === stations.length) console.log("Marseille n'est déjà plus proposé.");

const mentions = [];
(function scan(value, path) {
  if (typeof value === "string") { if (/Marseille/i.test(value)) mentions.push(path); return; }
  if (Array.isArray(value)) return value.forEach((item, index) => scan(item, `${path}[${index}]`));
  if (value && typeof value === "object" && value.constructor === Object) {
    for (const [key, item] of Object.entries(value)) if (key !== "stations") scan(item, path ? `${path}.${key}` : key);
  }
})(sejour, "");
console.log(mentions.length ? `À relire, Marseille cité dans : ${mentions.join(", ")}` : "Marseille n'est cité nulle part ailleurs dans le séjour.");

const bookings = await db.collection("reservations").where("sejour.id", "==", SEJOUR_ID).get();
const marseilleBookings = bookings.docs.filter((doc) => {
  const transport = doc.data().transport || {};
  return transport.departureCity === "Marseille" || transport.returnCity === "Marseille";
});
console.log(`Réservations déjà faites avec Marseille : ${marseilleBookings.length}${marseilleBookings.length ? " (" + marseilleBookings.map((d) => d.data().reference || d.id).join(", ") + ")" : ""}`);

// --- 2. Page /aide-financement ---
const pageRef = db.collection("pages").doc(AIDE_PAGE_ID);
const page = (await pageRef.get()).data();
if (!page || page.path !== "/aide-financement") throw new Error("Page /aide-financement introuvable.");

const SUBTITLE = "Comment financer son séjour Colocrew en 2027 : aides CAF, dispositifs complémentaires et accompagnement.";
const replacements = [
  // Polices hébergées sur le site : plus d'appel à Google Fonts.
  [/\s*@import url\('https:\/\/fonts\.googleapis\.com[^']*'\);/, ""],
  [
    /<p>Il existe encore différents leviers[\s\S]*?<\/p>/,
    "<p>Il existe différents leviers pour financer un séjour. Ces aides existent, mais leur communication et leur accessibilité ne sont pas toujours faciles : nous sommes là pour vous aider à les trouver.</p>",
  ],
  [
    /(<h2>L'aide CAF nationale<\/h2>\s*)<p>[\s\S]*?<\/p>/,
    "$1<p>C'est la plus accessible. Les règles ont changé en 2027 : pour les familles allocataires, l'aide de la CAF représente <strong style=\"color:#B8336A\">entre 200 € et 500 € par séjour</strong>, selon votre situation. Elle peut concerner nos séjours d'été de 10 jours comme le Ski Camp Évasion (7 jours, février 2027) : renseignez-vous auprès de votre CAF ou contactez-nous, nous vous aidons à faire la demande.</p>",
  ],
];

let body = String(page.body || "");
for (const [pattern, replacement] of replacements) {
  if (!pattern.test(body)) throw new Error(`Passage introuvable dans la page : ${pattern}`);
  body = body.replace(pattern, replacement);
}
const plain = (html) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
console.log(`\nSous-titre : ${page.subtitle}\n         → ${SUBTITLE}`);
console.log(`\nNouveau texte de la page :\n${plain(body)}`);

if (!shouldApply) {
  console.log("\nSimulation : rien n'a été écrit. Relancer avec --apply.");
  process.exit(0);
}
await sejourRef.update({ stations: keptStations });
await pageRef.update({ body, subtitle: SUBTITLE, updatedAt: FieldValue.serverTimestamp() });
console.log("\nÉcrit dans Firestore.");
