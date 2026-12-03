// Copie dans public/pdfjs les fichiers de pdf.js chargés par le navigateur (bibliothèque, worker, polices standard, cmaps, wasm).
// À relancer après chaque mise à jour de pdfjs-dist : npm run pdfjs:assets
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "node_modules", "pdfjs-dist");
const target = path.join(root, "public", "pdfjs");

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
// pdf.js est chargé tel quel par le navigateur : le passer dans webpack le casse (Object.defineProperty).
fs.copyFileSync(path.join(source, "legacy", "build", "pdf.min.mjs"), path.join(target, "pdf.min.mjs"));
fs.copyFileSync(path.join(source, "legacy", "build", "pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs"));
for (const dir of ["standard_fonts", "cmaps", "wasm"]) {
  fs.cpSync(path.join(source, dir), path.join(target, dir), { recursive: true });
}
const { version } = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
fs.writeFileSync(path.join(target, "VERSION"), version + "\n");
console.log("pdf.js " + version + " copié dans public/pdfjs");
