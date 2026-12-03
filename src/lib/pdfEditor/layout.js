// Mise en page d'un bloc : quelles lignes d'origine masquer, quel texte dessiner, où et avec quelle police.
// Le même résultat sert à l'aperçu (canvas) et à l'export (pdf-lib).
//
// Principe : une ligne d'origine identique, à la même place, n'est jamais redessinée.
// Seules les lignes réellement modifiées sont masquées puis réécrites, ce qui préserve au maximum le PDF.

import { ASC, DESC } from "./constants";
import { geometryState, isModified } from "./blocks";

const lineCoverCache = new WeakMap();

// Zone exacte occupée par une ligne d'origine, segment par segment, avec la police de chaque segment.
export function lineCover(line, registry) {
  let cover = lineCoverCache.get(line);
  if (!cover) {
    let top = Infinity;
    let bottom = -Infinity;
    for (const segment of line.segs) {
      const ink = registry.ink("pdf:" + segment.fontName, segment.str, segment.size);
      top = Math.min(top, line.base - ink.asc);
      bottom = Math.max(bottom, line.base + ink.desc);
    }
    const pad = Math.max(0.4, line.size * 0.05);
    cover = { x: line.x0 - pad, y: top - pad, w: line.x1 - line.x0 + pad * 2, h: bottom - top + pad * 2 };
    lineCoverCache.set(line, cover);
  }
  return cover;
}

function wrapParagraph(text, fits) {
  if (!text || fits(text)) return [text];
  const words = text.split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? current + " " + word : word;
    if (fits(candidate)) { current = candidate; continue; }
    if (current) lines.push(current);
    if (fits(word)) { current = word; continue; }
    // Mot plus long que la largeur : coupé caractère par caractère.
    let piece = "";
    for (const ch of word) {
      if (piece && !fits(piece + ch)) { lines.push(piece); piece = ""; }
      piece += ch;
    }
    current = piece;
  }
  lines.push(current);
  return lines;
}

// Coupe une ligne trop longue : le début qui tient, et le reste à reporter sur la ligne suivante.
function splitOverflow(text, fits) {
  const words = text.split(" ");
  let head = words[0];
  let index = 1;
  while (index < words.length && fits(head + " " + words[index])) {
    head += " " + words[index];
    index += 1;
  }
  return [head, words.slice(index).join(" ")];
}

// Morceaux de texte à dessiner pour une ligne (ligne entière, ou mot par mot si justifiée / sans glyphe d'espace).
function buildRuns(registry, fontKey, text, x, size, justifyWidth) {
  const entry = registry.get(fontKey);
  if (!justifyWidth && entry?.hasSpace) return [{ text, x }];
  const words = text.split(" ");
  const measure = (word) => registry.measure(fontKey, word, size);
  let space = registry.spaceWidth(fontKey, size);
  if (justifyWidth && words.length > 1) {
    const total = words.reduce((sum, word) => sum + measure(word), 0);
    space = (justifyWidth - total) / (words.length - 1);
  }
  const runs = [];
  let cursor = x;
  for (const word of words) {
    if (word) runs.push({ text: word, x: cursor });
    cursor += measure(word) + space;
  }
  return runs;
}

function originBox(origin) {
  const first = origin.lines[0];
  const last = origin.lines[origin.lines.length - 1];
  return { x: origin.x, y: first.base - ASC * first.size, w: origin.w, h: last.base - first.base + (ASC + DESC) * last.size };
}

export function layoutBlock(block, registry, sample) {
  if (block.kind === "erase") {
    const rect = { x: block.x, y: block.y, w: block.w, h: block.h };
    return { covers: [rect], coverColor: block.color, lines: [], box: rect, changed: true };
  }
  const origin = block.origin;
  const color = block.color ?? sample?.color ?? [0, 0, 0];
  const coverColor = block.bg ?? sample?.bg ?? [1, 1, 1];
  if (block.deleted) {
    return {
      covers: origin ? origin.lines.map((line) => lineCover(line, registry)) : [],
      coverColor, color, lines: [], box: origin ? originBox(origin) : { x: block.x, y: block.y, w: block.w, h: block.size },
      changed: true,
    };
  }

  if (!isModified(block)) return { covers: [], coverColor, color, lines: [], box: originBox(origin), changed: false };

  const state = geometryState(block);
  const canKeep = Boolean(origin) && !state.restyled && !state.moved;
  const paragraphs = block.text.replace(/\r/g, "").split("\n");
  const size = block.size;
  const width = block.w;

  // Police choisie d'après le texte qui sera effectivement redessiné.
  const redrawn = paragraphs.filter((paragraph, index) => !(canKeep && origin.lines[index]?.text === paragraph)).join(" ");
  const choice = registry.pick(block.fontKey, redrawn);
  const measure = (text) => registry.measure(choice.key, text, size);

  // Un bloc d'une seule ligne (titre, cellule) s'allonge au lieu de passer à la ligne, sauf si on a changé sa largeur.
  const wrapWidth = origin && origin.lines.length === 1 && Math.abs(block.w - origin.w) < 0.01 ? Infinity : width * 1.02 + 0.5;
  const spaceWidth = registry.spaceWidth(choice.key, size);
  // Une ligne justifiée peut resserrer ses espaces avant de déborder.
  const fits = (text) => {
    const lineWidth = measure(text);
    if (lineWidth <= wrapWidth) return true;
    if (block.align !== "justify") return false;
    const spaces = text.split(" ").length - 1;
    return lineWidth - spaces * spaceWidth * 0.35 <= wrapWidth;
  };
  // Ligne d'origine coupée faute de place (pleine largeur) : le paragraphe continue sur la suivante.
  const continues = (index) => {
    const line = origin?.lines[index];
    return Boolean(line && origin.lines[index + 1] && index + 1 < paragraphs.length && line.x1 - line.x0 >= origin.w * 0.7);
  };

  const visual = [];
  let carry = "";
  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = carry ? carry + (paragraphs[index] ? " " + paragraphs[index] : "") : paragraphs[index];
    carry = "";
    const originalLine = origin?.lines[index];
    if (canKeep && originalLine && visual.length === index && originalLine.text === paragraph) {
      visual.push({ text: paragraph, keep: true, originIndex: index });
      continue;
    }
    const clean = registry.sanitize(choice.key, paragraph);
    if (!fits(clean) && continues(index) && visual.length === index) {
      // Comme un traitement de texte : les mots en trop passent au début de la ligne suivante.
      const [head, rest] = splitOverflow(clean, fits);
      visual.push({ text: head, keep: false });
      carry = rest;
      continue;
    }
    for (const piece of wrapParagraph(clean, fits)) visual.push({ text: piece, keep: false });
  }

  // Positions : on garde l'emplacement des lignes d'origine tant que le style ne change pas.
  let previousBase = null;
  const lines = [];
  visual.forEach((line, index) => {
    const originalLine = origin?.lines[index];
    let base;
    if (originalLine && !state.restyled) base = originalLine.base + state.dy;
    else if (previousBase === null) base = block.y + ASC * size;
    else base = previousBase + block.lineHeight;
    previousBase = base;
    line.base = base;
    if (line.keep || !line.text) return;
    const lineWidth = measure(line.text);
    let x = block.x;
    let justifyWidth = null;
    if (block.align === "center") x = block.x + (width - lineWidth) / 2;
    else if (block.align === "right") x = block.x + width - lineWidth;
    else if (block.align === "justify") {
      if (index < visual.length - 1 && lineWidth > width * 0.75 && line.text.includes(" ")) justifyWidth = width;
    } else if (originalLine && !state.restyled) x = originalLine.x0 + state.dx;
    lines.push({ text: line.text, base, x, width: justifyWidth ?? lineWidth, runs: buildRuns(registry, choice.key, line.text, x, size, justifyWidth) });
  });

  const kept = new Set(visual.filter((line) => line.keep).map((line) => line.originIndex));
  const covers = origin ? origin.lines.filter((_, index) => !kept.has(index)).map((line) => lineCover(line, registry)) : [];

  let box;
  if (visual.length) {
    const first = visual[0].base;
    const last = visual[visual.length - 1].base;
    const minX = Math.min(block.x, ...lines.map((line) => line.x));
    const maxX = Math.max(block.x + width, ...lines.map((line) => line.x + line.width));
    box = { x: minX, y: first - ASC * size, w: maxX - minX, h: last - first + (ASC + DESC) * size };
  } else {
    box = { x: block.x, y: block.y, w: width, h: size };
  }

  const mixedFontLines = origin?.mixedFonts
    ? origin.lines.some((line, index) => !kept.has(index) && new Set(line.segs.map((segment) => segment.fontName)).size > 1)
    : false;

  return {
    covers, coverColor, color, lines, box,
    fontKey: choice.key,
    substituted: choice.substituted && lines.length > 0,
    pending: choice.pending,
    missing: choice.missing,
    overflow: Boolean(origin) && visual.length > origin.lines.length,
    mixedFontLines,
    changed: covers.length > 0 || lines.length > 0,
  };
}
