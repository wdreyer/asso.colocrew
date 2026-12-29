// Ski Camp Évasion : le départ de Marseille est retiré, la section Transport ne doit plus le citer.
import fs from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
if (!keyFile) throw new Error("FIREBASE_SERVICE_ACCOUNT_FILE manquant.");
const db = getFirestore(initializeApp({ projectId: "colocrew-5edf9", credential: cert(JSON.parse(fs.readFileSync(keyFile, "utf8"))) }));

const ref = db.collection("sejours").doc("mF96gojyZRwPOmmc2DYA");
const sections = (await ref.get()).data().sections || [];
let changed = 0;
const updated = sections.map((section) => ({
  ...section,
  subSections: (section.subSections || []).map((sub) => {
    if (typeof sub.text !== "string" || !sub.text.includes("Lyon et Marseille")) return sub;
    changed += 1;
    return { ...sub, text: sub.text.replace("Lyon et Marseille : + 150 €", "Lyon : + 150 €") };
  }),
}));
if (!changed) { console.log("Rien à changer."); process.exit(0); }
await ref.update({ sections: updated });
console.log(`Texte Transport corrigé (${changed} passage) : « Lyon : + 150 € ».`);
