// Modèle des blocs éditables.
// Coordonnées en points PDF, origine en haut à gauche de la page (y vers le bas).
//
// Bloc texte : { id, page, kind: "text", x, y, w, text, fontKey, size, lineHeight, align,
//               color, bg, deleted, origin }
//   - color / bg à null = couleur relevée automatiquement sur la page.
//   - origin = état d'origine figé (null pour un bloc ajouté), avec les lignes et leurs segments.
// Bloc masque : { id, page, kind: "erase", x, y, w, h, color }

import { ASC } from "./constants";

let counter = 0;
export function newId(prefix = "b") {
  counter += 1;
  return prefix + Date.now().toString(36) + counter.toString(36);
}

const EDITABLE = ["x", "y", "w", "text", "fontKey", "size", "lineHeight", "align"];

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

function spread(values) {
  return values.length ? Math.max(...values) - Math.min(...values) : 0;
}

export function detectAlign(lines) {
  if (lines.length < 2) return "left";
  const size = median(lines.map((line) => line.size));
  const tolerance = Math.max(1.5, size * 0.15);
  const lefts = lines.map((line) => line.x0);
  const rights = lines.map((line) => line.x1);
  const centers = lines.map((line) => (line.x0 + line.x1) / 2);
  const leftAligned = spread(lefts.slice(1)) < tolerance && lefts[0] >= Math.min(...lefts) - tolerance;
  const rightsButLast = rights.slice(0, -1);
  if (leftAligned && lines.length >= 3 && spread(rightsButLast) < tolerance && spread(lefts) < tolerance) return "justify";
  if (leftAligned) return "left";
  if (spread(centers) < tolerance) return "center";
  if (spread(rights) < tolerance) return "right";
  return "left";
}

function dominant(segments, field) {
  const weights = new Map();
  for (const segment of segments) weights.set(segment[field], (weights.get(segment[field]) || 0) + segment.str.length);
  return [...weights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// Construit un bloc texte à partir de lignes d'origine (triées de haut en bas).
export function makeTextBlock(page, lines, id = newId()) {
  const segments = lines.flatMap((line) => line.segs);
  const size = dominant(segments, "size") || lines[0].size;
  const fontName = dominant(segments, "fontName");
  const gaps = lines.slice(1).map((line, index) => line.base - lines[index].base);
  const lineHeight = gaps.length ? median(gaps) : Math.round(size * 1.2 * 100) / 100;
  const x = Math.min(...lines.map((line) => line.x0));
  const w = Math.max(...lines.map((line) => line.x1)) - x;
  const y = lines[0].base - ASC * size;
  const editable = {
    x, y, w,
    text: lines.map((line) => line.text).join("\n"),
    fontKey: "pdf:" + fontName,
    size,
    lineHeight,
    align: detectAlign(lines),
  };
  const mixedFonts = new Set(segments.map((segment) => segment.fontName)).size > 1;
  return {
    id, page, kind: "text", ...editable, color: null, bg: null, deleted: false,
    origin: Object.freeze({ ...editable, lines, mixedFonts }),
  };
}

export function makeNewTextBlock(page, x, y, fontKey, size = 12) {
  return {
    id: newId(), page, kind: "text", x, y, w: 160, text: "Nouveau texte", fontKey, size,
    lineHeight: Math.round(size * 1.2 * 100) / 100, align: "left", color: [0, 0, 0], bg: null, deleted: false, origin: null,
  };
}

export function makeEraseBlock(page, rect, color) {
  return { id: newId("e"), page, kind: "erase", ...rect, color: color || [1, 1, 1] };
}

const EPSILON = 0.01;
const same = (a, b) => Math.abs(a - b) < EPSILON;

// Ce qui a changé dans la mise en forme d'un bloc d'origine.
export function geometryState(block) {
  const origin = block.origin;
  if (!origin) return { restyled: true, moved: true, dx: 0, dy: 0 };
  const restyled = !same(block.size, origin.size) || !same(block.lineHeight, origin.lineHeight)
    || !same(block.w, origin.w) || block.align !== origin.align || block.fontKey !== origin.fontKey || block.color != null;
  const dx = block.x - origin.x;
  const dy = block.y - origin.y;
  return { restyled, moved: !same(dx, 0) || !same(dy, 0), dx, dy };
}

export function isModified(block) {
  if (block.kind === "erase" || !block.origin || block.deleted || block.bg != null) return true;
  const state = geometryState(block);
  return state.restyled || state.moved || block.text !== block.origin.text;
}

export function revertBlock(block) {
  if (!block.origin) return block;
  const restored = { ...block, color: null, bg: null, deleted: false };
  for (const field of EDITABLE) restored[field] = block.origin[field];
  return restored;
}

// Découpe un bloc d'origine non modifié en une ligne par bloc.
export function splitIntoLines(block) {
  if (!block.origin || block.origin.lines.length < 2) return [block];
  return block.origin.lines.map((line) => makeTextBlock(block.page, [line]));
}

// Découpe un bloc d'origine non modifié en segments (un par police / morceau de texte pdf.js).
export function splitIntoSegments(block) {
  if (!block.origin) return [block];
  const result = [];
  for (const line of block.origin.lines) {
    for (const segment of line.segs) {
      const text = segment.str.trim();
      if (!text) continue;
      result.push(makeTextBlock(block.page, [{
        text, x0: segment.x, x1: segment.x + segment.w, base: line.base, size: segment.size, segs: [segment],
      }]));
    }
  }
  return result.length ? result : [block];
}

// Fusionne des blocs d'origine non modifiés de la même page en un seul bloc.
export function mergeBlocks(blocks) {
  const lines = blocks.flatMap((block) => block.origin.lines);
  // Les lignes ayant la même ligne de base (morceaux d'une même ligne) sont regroupées.
  const sorted = [...lines].sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const merged = [];
  for (const line of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && Math.abs(previous.base - line.base) < line.size * 0.3) {
      previous.segs = [...previous.segs, ...line.segs];
      previous.text = previous.text + (line.x0 - previous.x1 > line.size * 0.12 ? " " : "") + line.text;
      previous.x1 = Math.max(previous.x1, line.x1);
      previous.x0 = Math.min(previous.x0, line.x0);
    } else {
      merged.push({ ...line });
    }
  }
  return makeTextBlock(blocks[0].page, merged);
}

export function canRestructure(block) {
  return block.kind === "text" && Boolean(block.origin) && !isModified(block);
}
