// Écrit les modifications dans une copie du PDF d'origine avec pdf-lib.
// Le contenu existant n'est pas réécrit : les zones modifiées sont masquées puis le nouveau texte est dessiné par-dessus.

import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { layoutBlock } from "./layout";

export async function exportPdf(options) {
  try {
    return await writePdf(options, false);
  } catch (problem) {
    // Une police refuse de s'intégrer : on refait l'export avec les polices standard équivalentes.
    console.warn("Export avec les polices d'origine impossible, nouvel essai avec les polices standard", problem);
    try {
      return await writePdf(options, true);
    } catch {
      throw problem;
    }
  }
}

async function writePdf({ bytes, pages, blocks, registry, samples }, standardOnly) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  doc.registerFontkit(fontkit);
  const embedded = new Map();
  const fontFor = (key) => (standardOnly && !registry.get(key)?.standardFont ? registry.standardFallback(key) : key);
  async function embed(key) {
    if (!embedded.has(key)) {
      const entry = registry.get(key);
      embedded.set(key, entry.standardFont
        ? doc.embedFont(entry.standardFont)
        : doc.embedFont(entry.bytes, { subset: false }));
    }
    return embedded.get(key);
  }

  const byPage = new Map();
  for (const block of blocks) {
    const layout = layoutBlock(block, registry, samples[block.id]);
    if (!layout.changed) continue;
    if (!byPage.has(block.page)) byPage.set(block.page, []);
    byPage.get(block.page).push({ block, layout });
  }

  for (const [pageIndex, items] of byPage) {
    const page = doc.getPage(pageIndex);
    const view = pages[pageIndex].view;
    const left = view[0];
    const top = view[3];
    // D'abord tous les masques de la page, puis les textes, pour qu'un bloc déplacé ne soit pas masqué par un autre.
    for (const { layout } of items) {
      const [r, g, b] = layout.coverColor;
      for (const cover of layout.covers) {
        page.drawRectangle({ x: left + cover.x, y: top - cover.y - cover.h, width: cover.w, height: cover.h, color: rgb(r, g, b), borderWidth: 0 });
      }
    }
    for (const { block, layout } of items) {
      if (!layout.lines.length) continue;
      const fontKey = fontFor(layout.fontKey);
      const font = await embed(fontKey);
      const [r, g, b] = layout.color;
      for (const line of layout.lines) {
        for (const run of line.runs) {
          const text = fontKey === layout.fontKey ? run.text : registry.sanitize(fontKey, run.text);
          page.drawText(text, { x: left + run.x, y: top - line.base, size: block.size, font, color: rgb(r, g, b) });
        }
      }
    }
  }
  return doc.save();
}
