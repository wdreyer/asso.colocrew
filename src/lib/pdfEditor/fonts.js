// Registre des polices de l'éditeur PDF.
// Chaque police sert à la fois à mesurer le texte (pdf-lib), à l'afficher dans l'aperçu (FontFace)
// et à l'intégrer dans le PDF exporté : l'aperçu et l'export utilisent donc exactement les mêmes largeurs.

import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { describeFont, googleCandidates, normalizeFamily, parseFontName } from "./fontNames";
import { DEFAULT_INK_ASC, DEFAULT_INK_DESC } from "./constants";

const SANS = "Helvetica, Arial, sans-serif";
const SERIF = '"Times New Roman", Times, serif';
const MONO = '"Courier New", Courier, monospace';

const STANDARD_FONTS = [
  ["std:Helvetica", StandardFonts.Helvetica, "Helvetica", 400, false, SANS],
  ["std:Helvetica-Bold", StandardFonts.HelveticaBold, "Helvetica", 700, false, SANS],
  ["std:Helvetica-Oblique", StandardFonts.HelveticaOblique, "Helvetica", 400, true, SANS],
  ["std:Helvetica-BoldOblique", StandardFonts.HelveticaBoldOblique, "Helvetica", 700, true, SANS],
  ["std:Times-Roman", StandardFonts.TimesRoman, "Times", 400, false, SERIF],
  ["std:Times-Bold", StandardFonts.TimesRomanBold, "Times", 700, false, SERIF],
  ["std:Times-Italic", StandardFonts.TimesRomanItalic, "Times", 400, true, SERIF],
  ["std:Times-BoldItalic", StandardFonts.TimesRomanBoldItalic, "Times", 700, true, SERIF],
  ["std:Courier", StandardFonts.Courier, "Courier", 400, false, MONO],
  ["std:Courier-Bold", StandardFonts.CourierBold, "Courier", 700, false, MONO],
  ["std:Courier-Oblique", StandardFonts.CourierOblique, "Courier", 400, true, MONO],
  ["std:Courier-BoldOblique", StandardFonts.CourierBoldOblique, "Courier", 700, true, MONO],
];

const SPACE_LIKE = /[\t  -   　]/g;
const INVISIBLE = /[​-‍⁠﻿­]/g;
const DEFAULT_SPACE_EM = 0.25;

let faceCounter = 0;

function standardKey({ serif, mono, weight, italic }) {
  const bold = weight >= 600;
  if (mono) return "std:Courier" + (bold && italic ? "-BoldOblique" : bold ? "-Bold" : italic ? "-Oblique" : "");
  if (serif) return "std:Times" + (bold && italic ? "-BoldItalic" : bold ? "-Bold" : italic ? "-Italic" : "-Roman");
  return "std:Helvetica" + (bold && italic ? "-BoldOblique" : bold ? "-Bold" : italic ? "-Oblique" : "");
}

function uniqueChars(text) {
  return [...new Set(text.replace(SPACE_LIKE, " ").replace(INVISIBLE, ""))].filter((ch) => ch !== " " && ch !== "\n");
}

export class FontRegistry {
  constructor(onChange = () => {}) {
    this.entries = new Map();
    this.onChange = onChange;
    this.googleLoads = new Map();
    this.widthCache = new Map();
    this.scratch = null;
  }

  async init() {
    this.scratch = await PDFDocument.create();
    this.scratch.registerFontkit(fontkit);
    for (const [key, name, family, weight, italic, css] of STANDARD_FONTS) {
      const pdfFont = await this.scratch.embedFont(name);
      this.#register({
        key, source: "std", standardFont: name, family, weight, italic,
        serif: css === SERIF, mono: css === MONO,
        label: describeFont(family, weight, italic) + " (standard)",
        pdfFont, reliable: true, cssFamily: css, cssWeight: weight, cssStyle: italic ? "italic" : "normal",
      });
    }
  }

  get(key) {
    return this.entries.get(key);
  }

  list() {
    return [...this.entries.values()];
  }

  #register(entry) {
    const charset = entry.pdfFont ? new Set(entry.pdfFont.getCharacterSet()) : new Set();
    const hasSpace = charset.has(32);
    let spaceEm = DEFAULT_SPACE_EM;
    if (hasSpace) {
      try { spaceEm = entry.pdfFont.widthOfTextAtSize(" ", 1); } catch { /* valeur par défaut */ }
    }
    const full = { charset, hasSpace, spaceEm, ...entry };
    this.entries.set(full.key, full);
    return full;
  }

  // pdf-lib ne lit vraiment la police qu'à l'enregistrement : certaines polices extraites des PDF
  // passent la mesure puis font échouer l'export. On fait donc un vrai export d'essai, isolé.
  async #probe(bytes) {
    const trial = await PDFDocument.create();
    trial.registerFontkit(fontkit);
    const font = await trial.embedFont(bytes, { subset: false });
    const chars = font.getCharacterSet().filter((code) => code > 32 && code !== 0xad).slice(0, 400);
    const text = String.fromCodePoint(...chars).replace(/\s/g, "") + " A";
    trial.addPage().drawText(text, { font, size: 10 });
    await trial.save();
  }

  async #addBytes(entry, bytes) {
    await this.#probe(bytes);
    const pdfFont = await this.scratch.embedFont(bytes, { subset: false });
    let fk = null;
    try { fk = fontkit.create(bytes); } catch { /* les encres seront estimées */ }
    let cssFamily = entry.serif ? SERIF : entry.mono ? MONO : SANS;
    let cssWeight = entry.weight;
    let cssStyle = entry.italic ? "italic" : "normal";
    if (typeof FontFace !== "undefined") {
      const name = "pdfedit-" + ++faceCounter;
      try {
        const face = new FontFace(name, bytes);
        await face.load();
        document.fonts.add(face);
        cssFamily = '"' + name + '", ' + cssFamily;
        cssWeight = 400;
        cssStyle = "normal";
      } catch {
        // Le navigateur refuse la police : l'aperçu utilise une police proche, l'export reste exact.
      }
    }
    return this.#register({ ...entry, bytes, pdfFont, fk, cssFamily, cssWeight, cssStyle });
  }

  // Police intégrée au PDF d'origine, récupérée via pdf.js.
  async addPdfFont(fontName, pdfjsFont, samples) {
    const parsed = parseFontName(pdfjsFont?.name || fontName, {
      bold: pdfjsFont?.bold, black: pdfjsFont?.black, italic: pdfjsFont?.italic,
      serif: pdfjsFont?.isSerifFont, mono: pdfjsFont?.isMonospace,
    });
    const base = {
      key: "pdf:" + fontName, source: "pdf", parsed, family: parsed.family, weight: parsed.weight,
      italic: parsed.italic, serif: parsed.serif, mono: parsed.mono, pdfName: parsed.postscript,
      label: describeFont(parsed.family, parsed.weight, parsed.italic) + " (police du PDF)",
    };
    if (pdfjsFont?.data && !pdfjsFont.missingFile) {
      try {
        const entry = await this.#addBytes(base, pdfjsFont.data);
        entry.reliable = this.#verify(entry, samples);
        return entry;
      } catch {
        // police illisible : traitée comme absente
      }
    }
    // Police non intégrée : si c'est une des 14 polices standard, pdf-lib la fournit à l'identique.
    const stdMatch = parsed.standardName ? STANDARD_FONTS.find(([, name]) => name === StandardFonts[parsed.standardName])?.[0] : null;
    return this.#register({ ...base, pdfFont: null, reliable: false, stdMatch, cssFamily: SANS, cssWeight: parsed.weight, cssStyle: parsed.italic ? "italic" : "normal" });
  }

  // Vérifie que la table de caractères de la police correspond bien au texte du PDF,
  // en comparant les largeurs mesurées à celles relevées par pdf.js.
  #verify(entry, samples) {
    const chars = new Set();
    const ratios = [];
    for (const { str, width, size } of samples) {
      const list = uniqueChars(str);
      list.forEach((ch) => chars.add(ch));
      if (str.trim().length < 2 || !(size > 0) || !(width > 0)) continue;
      if (!list.every((ch) => entry.charset.has(ch.codePointAt(0)))) continue;
      const measured = this.measure(entry.key, str, size);
      if (measured > 0) ratios.push(width / measured);
    }
    const missing = [...chars].filter((ch) => !entry.charset.has(ch.codePointAt(0))).length;
    const missingShare = chars.size ? missing / chars.size : 0;
    if (!ratios.length) return missingShare < 0.1;
    ratios.sort((a, b) => a - b);
    const median = ratios[ratios.length >> 1];
    return missingShare < 0.3 && median > 0.93 && median < 1.07;
  }

  async loadGoogle(family, weight = 400, italic = false) {
    const id = family + "|" + weight + "|" + (italic ? 1 : 0);
    if (!this.googleLoads.has(id)) {
      this.googleLoads.set(id, (async () => {
        const query = new URLSearchParams({ family, weight: String(weight), italic: italic ? "1" : "0" });
        const response = await fetch("/api/editpdf/font?" + query);
        if (!response.ok) return null;
        const bytes = new Uint8Array(await response.arrayBuffer());
        const realWeight = Number(response.headers.get("X-Font-Weight")) || weight;
        const realItalic = response.headers.get("X-Font-Italic") === "1";
        const key = "google:" + family + ":" + realWeight + ":" + (realItalic ? 1 : 0);
        if (!this.entries.has(key)) {
          const entry = await this.#addBytes({
            key, source: "google", family, weight: realWeight, italic: realItalic,
            serif: /serif|tinos|garamond|gelasio|caladea/i.test(family) && !/sans/i.test(family),
            mono: /mono|cousine|code/i.test(family),
            label: describeFont(family, realWeight, realItalic) + " (Google Fonts)",
          }, bytes);
          entry.reliable = true;
          this.onChange();
        }
        return key;
      })().catch(() => null));
    }
    return this.googleLoads.get(id);
  }

  async #loadFirst(families, weight, italic) {
    for (const family of families) {
      const key = await this.loadGoogle(family, weight, italic);
      if (key) return key;
    }
    return null;
  }

  async addUpload(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fk = fontkit.create(bytes);
    const parsed = parseFontName(fk.postscriptName || file.name.replace(/\.[a-z]+$/i, ""));
    const family = fk.familyName || parsed.family;
    const key = "upload:" + family + ":" + (fk.subfamilyName || "") + ":" + bytes.length;
    if (!this.entries.has(key)) {
      const entry = await this.#addBytes({
        key, source: "upload", family, weight: parsed.weight, italic: parsed.italic,
        serif: parsed.serif, mono: parsed.mono, parsed: { ...parsed, family },
        label: (fk.fullName || family) + " (fichier)",
      }, bytes);
      entry.reliable = true;
      this.onChange();
    }
    return key;
  }

  // Même famille en gras / italique : police déjà connue, standard ou téléchargée.
  async variant(key, weight, italic) {
    const entry = this.get(key);
    if (!entry) return null;
    const family = normalizeFamily(entry.family);
    const known = this.list().find((other) => other.reliable && other.pdfFont
      && normalizeFamily(other.family) === family && other.weight === weight && other.italic === italic);
    if (known) return known.key;
    if (entry.source === "std") return standardKey({ ...entry, weight, italic });
    const families = entry.source === "google" ? [entry.family] : googleCandidates(entry.parsed || entry);
    return this.#loadFirst(families, weight, italic);
  }

  // Caractères du texte que la police ne sait pas afficher (tous si la police est inutilisable).
  missing(key, text) {
    const entry = this.get(key);
    const chars = uniqueChars(text);
    if (!entry?.pdfFont || !entry.reliable) return chars;
    return chars.filter((ch) => !entry.charset.has(ch.codePointAt(0)));
  }

  usable(key) {
    const entry = this.get(key);
    return Boolean(entry?.pdfFont && entry.reliable);
  }

  standardFallback(key) {
    const entry = this.get(key);
    return standardKey(entry || { weight: 400, italic: false });
  }

  // Police de remplacement : même famille complète sur Google Fonts, sinon un équivalent.
  // Le chargement est lancé à la première demande ; onChange() prévient quand elle est prête.
  fallback(key) {
    const entry = this.get(key);
    if (!entry || entry.source === "std") return { key: null, pending: false };
    if (entry.stdMatch) return { key: entry.stdMatch, pending: false };
    if (entry.fallbackKey) return { key: entry.fallbackKey, pending: false };
    if (!entry.fallbackPromise) {
      const families = googleCandidates(entry.parsed || entry);
      entry.fallbackPromise = this.#loadFirst(families, entry.weight, entry.italic).then((found) => {
        entry.fallbackKey = found && found !== key ? found : null;
        entry.fallbackDone = true;
        this.onChange();
      });
    }
    return { key: null, pending: !entry.fallbackDone };
  }

  // Choisit la police qui affichera le texte : l'originale si possible, sinon la meilleure remplaçante.
  pick(key, text) {
    if (this.usable(key) && this.missing(key, text).length === 0) return { key, substituted: false, pending: false, missing: [] };
    const fallback = this.fallback(key);
    const standard = this.standardFallback(key);
    const candidates = [fallback.key, standard].filter(Boolean);
    for (const candidate of candidates) {
      if (this.usable(candidate) && this.missing(candidate, text).length === 0) {
        return { key: candidate, substituted: true, pending: fallback.pending && candidate === standard, missing: [] };
      }
    }
    const pool = [this.usable(key) ? key : null, ...candidates].filter((candidate) => candidate && this.usable(candidate));
    const best = pool.sort((a, b) => this.missing(a, text).length - this.missing(b, text).length)[0];
    return { key: best, substituted: best !== key, pending: fallback.pending, missing: this.missing(best, text) };
  }

  // Remplace ce que la police ne peut pas afficher (espaces spéciaux, caractères absents).
  sanitize(key, text) {
    const entry = this.get(key);
    const cleaned = text.replace(SPACE_LIKE, " ").replace(INVISIBLE, "");
    if (!entry?.pdfFont) return cleaned;
    const replacement = entry.charset.has(63) ? "?" : "";
    let out = "";
    for (const ch of cleaned) out += ch === " " || entry.charset.has(ch.codePointAt(0)) ? ch : replacement;
    return out;
  }

  #unitWidth(entry, text) {
    if (!text) return 0;
    const cacheKey = entry.key + "\u0000" + text;
    let width = this.widthCache.get(cacheKey);
    if (width === undefined) {
      try {
        if (entry.hasSpace || !text.includes(" ")) width = entry.pdfFont.widthOfTextAtSize(text, 1);
        else {
          const words = text.split(" ");
          width = words.reduce((sum, word) => sum + (word ? entry.pdfFont.widthOfTextAtSize(word, 1) : 0), 0)
            + (words.length - 1) * entry.spaceEm;
        }
      } catch {
        width = text.length * 0.5;
      }
      if (this.widthCache.size > 50000) this.widthCache.clear();
      this.widthCache.set(cacheKey, width);
    }
    return width;
  }

  measure(key, text, size) {
    const entry = this.get(key);
    if (!entry?.pdfFont) return text.length * 0.5 * size;
    return this.#unitWidth(entry, text) * size;
  }

  spaceWidth(key, size) {
    const entry = this.get(key);
    return (entry ? entry.spaceEm : DEFAULT_SPACE_EM) * size;
  }

  // Hauteur réellement encrée par un texte (au-dessus / au-dessous de la ligne de base).
  ink(key, text, size) {
    const entry = this.get(key);
    if (entry?.fk && entry.reliable && text.trim()) {
      try {
        const box = entry.fk.layout(text).bbox;
        const scale = size / entry.fk.unitsPerEm;
        if (Number.isFinite(box.maxY) && box.maxY > box.minY) {
          return { asc: Math.max(box.maxY * scale, 0.3 * size), desc: Math.max(-box.minY * scale, 0) };
        }
      } catch { /* estimation par défaut */ }
    }
    return { asc: DEFAULT_INK_ASC * size, desc: DEFAULT_INK_DESC * size };
  }

  cssFont(key, px) {
    const entry = this.get(key) || this.get("std:Helvetica");
    return entry.cssStyle + " " + entry.cssWeight + " " + px + "px " + entry.cssFamily;
  }
}
