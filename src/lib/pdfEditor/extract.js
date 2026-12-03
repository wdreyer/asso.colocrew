// Chargement d'un PDF avec pdf.js et extraction du texte en lignes puis en blocs.

import { makeTextBlock } from "./blocks";

let pdfjsPromise = null;

export function getPdfjs() {
  if (!pdfjsPromise) {
    // pdf.js, son worker et ses ressources sont copiés dans public/pdfjs (npm run pdfjs:assets)
    // et chargés hors bundle : webpack casse le module ESM de pdf.js 5.
    pdfjsPromise = import(/* webpackIgnore: true */ "/pdfjs/pdf.min.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

export async function openPdf(bytes) {
  const pdfjs = await getPdfjs();
  // pdf.js transfère le tampon au worker : on lui en donne une copie pour garder l'original.
  return pdfjs.getDocument({
    data: bytes.slice(),
    fontExtraProperties: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    wasmUrl: "/pdfjs/wasm/",
    isEvalSupported: false,
  }).promise;
}

function toSegments(items, view) {
  const segments = [];
  let rotated = 0;
  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;
    const [a, b, c, d, e, f] = item.transform;
    // Seul le texte horizontal est éditable ; le reste reste visible tel quel.
    if (Math.abs(b) > Math.abs(a) * 0.01 || Math.abs(c) > Math.abs(d) * 0.01 || a <= 0 || d <= 0) {
      rotated += 1;
      continue;
    }
    segments.push({
      str: item.str,
      x: e - view[0],
      base: view[3] - f,
      w: item.width,
      size: Math.round(d * 100) / 100,
      fontName: item.fontName,
    });
  }
  return { segments, rotated };
}

// Regroupe les segments ayant la même ligne de base, puis coupe aux grands écarts (colonnes).
function buildLines(segments, monoFonts = new Set()) {
  const sorted = [...segments].sort((s1, s2) => s1.base - s2.base || s1.x - s2.x);
  const rows = [];
  for (const segment of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.base - segment.base) <= Math.min(row.size, segment.size) * 0.25) {
      row.items.push(segment);
      row.size = Math.max(row.size, segment.size);
    } else {
      rows.push({ base: segment.base, size: segment.size, items: [segment] });
    }
  }
  // Un exposant ("1er") placé dans l'écart explique celui-ci : ce n'est pas un changement de colonne.
  const bridged = (row, x0, x1) => segments.some((other) => !row.items.includes(other)
    && Math.abs(other.base - row.base) < row.size * 0.7 && other.x >= x0 - 1 && other.x + other.w <= x1 + 1);
  const lines = [];
  for (const row of rows) {
    const items = row.items.sort((s1, s2) => s1.x - s2.x);
    let current = null;
    for (const segment of items) {
      const gap = current ? segment.x - current.x1 : 0;
      const size = Math.max(segment.size, current?.size || 0);
      // Au-delà de 0,45 em entre deux morceaux, on considère qu'il s'agit de colonnes (tableaux, listes).
      // En chasse fixe (Courier…), une espace vaut 0,6 em : on tolère jusqu'à deux espaces et demie.
      const mono = current && monoFonts.has(segment.fontName) && monoFonts.has(current.segs[current.segs.length - 1].fontName);
      const limit = mono ? Math.max(size * 0.45, charWidth(current.segs[current.segs.length - 1], size) * 2.6) : size * 0.45;
      const columnBreak = gap > limit && !(gap < size * 1.2 && bridged(row, current.x1, segment.x));
      if (!current || columnBreak || gap < -size * 0.5) {
        current = { text: segment.str, x0: segment.x, x1: segment.x + segment.w, base: segment.base, size: segment.size, segs: [segment] };
        lines.push(current);
        continue;
      }
      const needsSpace = gap > size * 0.12 && !current.text.endsWith(" ") && !segment.str.startsWith(" ");
      current.text += (needsSpace ? " " : "") + segment.str;
      current.x1 = Math.max(current.x1, segment.x + segment.w);
      current.segs.push(segment);
      if (segment.str.length > current.text.length / 2) current.size = segment.size;
    }
  }
  for (const line of lines) {
    line.text = line.text.replace(/\s+/g, " ").trim();
    const weights = new Map();
    for (const segment of line.segs) weights.set(segment.fontName, (weights.get(segment.fontName) || 0) + segment.str.length);
    line.fontName = [...weights.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const sizes = new Map();
    for (const segment of line.segs) sizes.set(segment.size, (sizes.get(segment.size) || 0) + segment.str.length);
    line.size = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return lines.filter((line) => line.text);
}

function charWidth(segment, size) {
  const count = [...segment.str].length;
  return count && segment.w > 0 ? segment.w / count : size * 0.6;
}

// Empile les lignes en paragraphes : même police, même taille, interligne régulier, colonnes qui se chevauchent.
export function buildBlocks(pageIndex, lines, mode = "lines") {
  // Mode « lignes » : chaque ligne est un bloc indépendant (adresses, formulaires, tableaux).
  if (mode === "lines") {
    return [...lines].sort((l1, l2) => l1.base - l2.base || l1.x0 - l2.x0).map((line) => makeTextBlock(pageIndex, [line]));
  }
  const sorted = [...lines].sort((l1, l2) => l1.base - l2.base || l1.x0 - l2.x0);
  const groups = [];
  for (const line of sorted) {
    let best = null;
    let bestGap = Infinity;
    for (const group of groups) {
      const last = group.lines[group.lines.length - 1];
      const size = group.size;
      const gap = line.base - last.base;
      if (gap < size * 0.5 || gap > size * 1.75) continue;
      if (Math.abs(line.size - size) > size * 0.15) continue;
      if (line.fontName !== group.fontName) continue;
      if (group.lines.length >= 2) {
        const lineHeight = group.lines[1].base - group.lines[0].base;
        if (Math.abs(gap - lineHeight) > lineHeight * 0.25) continue;
      }
      const overlap = Math.min(line.x1, group.x1) - Math.max(line.x0, group.x0);
      if (overlap < Math.min(line.x1 - line.x0, group.x1 - group.x0) * 0.3) continue;
      if (gap < bestGap) { best = group; bestGap = gap; }
    }
    if (best) {
      best.lines.push(line);
      best.x0 = Math.min(best.x0, line.x0);
      best.x1 = Math.max(best.x1, line.x1);
    } else {
      groups.push({ lines: [line], size: line.size, fontName: line.fontName, x0: line.x0, x1: line.x1 });
    }
  }
  return groups.map((group) => makeTextBlock(pageIndex, group.lines));
}

// Lit toutes les pages : dimensions, blocs de texte et polices utilisées.
export async function extractDocument(pdf, onProgress = () => {}, mode = "lines") {
  const pages = [];
  const lines = [];
  const blocks = [];
  const fonts = new Map();
  let rotatedTotal = 0;
  for (let index = 0; index < pdf.numPages; index += 1) {
    const page = await pdf.getPage(index + 1);
    const view = page.view;
    pages.push({ index, view, width: view[2] - view[0], height: view[3] - view[1], rotate: page.rotate });
    // La liste d'opérations charge les polices dans commonObjs.
    await page.getOperatorList();
    const content = await page.getTextContent();
    const { segments, rotated } = toSegments(content.items, view);
    rotatedTotal += rotated;
    for (const segment of segments) {
      if (!fonts.has(segment.fontName)) {
        const font = page.commonObjs.has(segment.fontName) ? page.commonObjs.get(segment.fontName) : null;
        fonts.set(segment.fontName, { font, samples: [] });
      }
      const info = fonts.get(segment.fontName);
      if (info.samples.length < 60) info.samples.push({ str: segment.str, width: segment.w, size: segment.size });
    }
    const monoFonts = new Set([...fonts.entries()]
      .filter(([name, info]) => info.font?.isMonospace || /courier|mono|consol|typewriter|ocr/i.test(info.font?.name || name))
      .map(([name]) => name));
    const pageLines = buildLines(segments, monoFonts);
    lines.push(pageLines);
    blocks.push(...buildBlocks(index, pageLines, mode));
    onProgress((index + 1) / pdf.numPages);
  }
  return { pages, blocks, lines, fonts, rotated: rotatedTotal };
}
