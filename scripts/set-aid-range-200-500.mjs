// Aides VACAF annoncées sur les pages séjour : 200 à 500 € par séjour, comme sur /aide-financement.
import fs from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
if (!keyFile) throw new Error("FIREBASE_SERVICE_ACCOUNT_FILE manquant.");
const db = getFirestore(initializeApp({ projectId: "colocrew-5edf9", credential: cert(JSON.parse(fs.readFileSync(keyFile, "utf8"))) }));

const OLD = /de 300 à 600 €/g;
const NEW = "de 200 à 500 €";
const snapshot = await db.collection("sejours").get();
for (const doc of snapshot.docs) {
  const sections = doc.data().sections || [];
  let changed = 0;
  const updated = sections.map((section) => ({
    ...section,
    subSections: (section.subSections || []).map((sub) => {
      if (typeof sub.text !== "string" || !OLD.test(sub.text)) return sub;
      OLD.lastIndex = 0;
      changed += 1;
      return { ...sub, text: sub.text.replace(OLD, NEW) };
    }),
  }));
  if (!changed) continue;
  await doc.ref.update({ sections: updated });
  console.log(`${doc.data().name} : ${changed} passage(s) → « ${NEW} »`);
}
console.log("Terminé.");
