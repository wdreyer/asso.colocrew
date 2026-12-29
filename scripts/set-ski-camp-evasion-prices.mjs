// Ski Camp Évasion (février 2027) : tarif 450–900 € partout.
// Sans --apply : affiche seulement ce qui changerait.
import fs from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { calculateReservationPriceRange, formatPriceRange } from "../src/lib/pricing.js";

const shouldApply = process.argv.includes("--apply");
const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
if (!keyFile) throw new Error("FIREBASE_SERVICE_ACCOUNT_FILE manquant.");
const db = getFirestore(initializeApp({ projectId: "colocrew-5edf9", credential: cert(JSON.parse(fs.readFileSync(keyFile, "utf8"))) }));

const SEJOUR_ID = "mF96gojyZRwPOmmc2DYA";
const START = "2027-02-13";
const MIN = 450;
const MAX = 900;
// Réservation créée à la main avec l'ancien minimum (350 €).
const BOOKING_ID = "B3P2fod9FrXlVtXaux8e";
const OLD_TEXT = /De 500 à 1[\s\u00a0\u202f]?200 €/g;
const NEW_TEXT = `De ${MIN} à ${MAX} €`;

const sejourRef = db.collection("sejours").doc(SEJOUR_ID);
const sejour = (await sejourRef.get()).data();
if (!sejour) throw new Error("Séjour introuvable.");

const textChanges = [];
function replaceText(value, path) {
  if (typeof value === "string") {
    const next = value.replace(OLD_TEXT, NEW_TEXT);
    if (next !== value) textChanges.push(path);
    return next;
  }
  if (Array.isArray(value)) return value.map((item, index) => replaceText(item, `${path}[${index}]`));
  if (value && typeof value === "object" && value.constructor === Object) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceText(item, path ? `${path}.${key}` : key)]));
  }
  return value;
}

const { dates = [], ...rest } = sejour;
const updatedRest = replaceText(rest, "");
let sessionFound = false;
const updatedDates = dates.map((session) => {
  if (String(session.startDate || "").slice(0, 10) !== START) return session;
  sessionFound = true;
  console.log(`Session ${START} : ${session.priceMin}–${session.priceMax} € → ${MIN}–${MAX} €`);
  return { ...session, priceMin: MIN, priceMax: MAX };
});
if (!sessionFound) throw new Error(`Session du ${START} introuvable.`);
console.log(`Séjour : ${sejour.priceMin}–${sejour.priceMax} € → ${MIN}–${MAX} €`);
console.log(textChanges.length ? `Texte « ${NEW_TEXT} » dans : ${textChanges.join(", ")}` : "Aucun texte « De 500 à 1 200 € » trouvé.");

// Seuls les champs modifiés sont réécrits.
const changedKeys = [...new Set(textChanges.map((path) => path.split(/[.[]/)[0]))];
const sejourUpdate = { dates: updatedDates, priceMin: MIN, priceMax: MAX };
for (const key of changedKeys) sejourUpdate[key] = updatedRest[key];

const bookingRef = db.collection("reservations").doc(BOOKING_ID);
const booking = (await bookingRef.get()).data();
let bookingUpdate = null;
if (!booking) {
  console.log("Réservation introuvable, ignorée.");
} else {
  const payment = booking.payment || {};
  const childCount = Array.isArray(booking.children) ? booking.children.length : 2;
  const range = calculateReservationPriceRange(
    { min: MIN, max: MAX },
    { childCount, transportFee: Number(payment.transportFee) || 0, stayDiscountPercent: Number(payment.promo?.value) || 0 },
  );
  console.log(`Réservation : ${payment.estimatedPriceString} → ${formatPriceRange(range)}`);
  bookingUpdate = {
    "payment.basePrice": MAX,
    "payment.basePriceMin": MIN,
    "payment.basePriceMax": MAX,
    "payment.estimatedPriceMin": range.min,
    "payment.estimatedPriceMax": range.max,
    "payment.estimatedPriceString": formatPriceRange(range),
  };
}

if (!shouldApply) {
  console.log("\nSimulation : rien n'a été écrit. Relancer avec --apply.");
  process.exit(0);
}
await sejourRef.update(sejourUpdate);
if (bookingUpdate) await bookingRef.update(bookingUpdate);
console.log("\nÉcrit dans Firestore.");
