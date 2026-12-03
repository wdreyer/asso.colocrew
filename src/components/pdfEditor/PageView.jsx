"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { layoutBlock, lineCover } from "@/src/lib/pdfEditor/layout";
import { isModified } from "@/src/lib/pdfEditor/blocks";
import { cssColor, sampleBackground, sampleInk } from "@/src/lib/pdfEditor/colors";

function unionRect(rects) {
  const x0 = Math.min(...rects.map((rect) => rect.x));
  const y0 = Math.min(...rects.map((rect) => rect.y));
  const x1 = Math.max(...rects.map((rect) => rect.x + rect.w));
  const y1 = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function boxClass(block, selected, showBlocks) {
  if (selected) return "outline outline-2 outline-blue-600 bg-blue-500/5";
  if (block.kind === "erase") return "outline-dashed outline-1 outline-fuchsia-500/80 hover:bg-fuchsia-500/10";
  if (block.deleted) return "outline-dashed outline-1 outline-red-500 bg-red-500/10";
  if (isModified(block)) return "outline outline-1 outline-amber-500 hover:bg-amber-400/10";
  return showBlocks ? "outline-dashed outline-1 outline-sky-500/40 hover:bg-sky-400/10" : "hover:outline hover:outline-1 hover:outline-sky-500/60";
}

function PageView({
  pdf, page, zoom, blocks, registry, fontsVersion, samples, selection, tool, showBlocks, showOriginal,
  onSelect, onChange, onCreateText, onCreateErase, onSamples, onEditText,
}) {
  const wrapRef = useRef(null);
  const baseRef = useRef(null);
  const overlayRef = useRef(null);
  const layerRef = useRef(null);
  const dragRef = useRef(null);
  // Échelle du dernier rendu terminé : on ne lit les pixels que d'un rendu complet.
  const readyScaleRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(0);
  const [draft, setDraft] = useState(null);
  const pixelScale = zoom * (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true); }, { rootMargin: "800px" });
    observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, []);

  // Rendu de la page d'origine par pdf.js (toujours sans rotation : les coordonnées restent celles du PDF).
  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    let task = null;
    (async () => {
      const pdfPage = await pdf.getPage(page.index + 1);
      if (cancelled) return;
      const viewport = pdfPage.getViewport({ scale: pixelScale, rotation: 0 });
      const canvas = baseRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      readyScaleRef.current = null;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      task = pdfPage.render({ canvasContext: context, viewport, canvas });
      await task.promise;
      if (!cancelled) {
        readyScaleRef.current = pixelScale;
        setRendered((count) => count + 1);
      }
    })().catch((error) => {
      if (error?.name !== "RenderingCancelledException") console.error(error);
    });
    return () => { cancelled = true; task?.cancel(); };
  }, [visible, pdf, page.index, pixelScale]);

  // Couleurs du fond et du texte relevées une fois par bloc d'origine.
  useEffect(() => {
    if (!rendered || readyScaleRef.current !== pixelScale) return;
    const context = baseRef.current.getContext("2d", { willReadFrequently: true });
    const found = {};
    for (const block of blocks) {
      if (block.kind !== "text" || !block.origin || samples[block.id]) continue;
      const rects = block.origin.lines.map((line) => lineCover(line, registry));
      const bg = sampleBackground(context, pixelScale, unionRect(rects));
      found[block.id] = { bg, color: sampleInk(context, pixelScale, rects, bg) };
    }
    if (Object.keys(found).length) onSamples(found);
  }, [rendered, blocks, samples, registry, pixelScale, onSamples]);

  const layouts = useMemo(
    () => new Map(blocks.map((block) => [block.id, layoutBlock(block, registry, samples[block.id])])),
    // fontsVersion : une police de remplacement vient d'être chargée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, registry, samples, fontsVersion],
  );

  // Aperçu des modifications : masques puis nouveaux textes, exactement comme à l'export.
  useEffect(() => {
    const canvas = overlayRef.current;
    canvas.width = Math.floor(page.width * pixelScale);
    canvas.height = Math.floor(page.height * pixelScale);
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (showOriginal) return;
    context.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    for (const block of blocks) {
      const layout = layouts.get(block.id);
      if (!layout.changed) continue;
      context.fillStyle = cssColor(layout.coverColor);
      for (const cover of layout.covers) context.fillRect(cover.x, cover.y, cover.w, cover.h);
    }
    context.textBaseline = "alphabetic";
    for (const block of blocks) {
      const layout = layouts.get(block.id);
      if (!layout.lines.length) continue;
      context.fillStyle = cssColor(layout.color);
      context.font = registry.cssFont(layout.fontKey, block.size);
      for (const line of layout.lines) {
        for (const run of line.runs) context.fillText(run.text, run.x, line.base);
      }
    }
  }, [blocks, layouts, registry, page.width, page.height, pixelScale, showOriginal]);

  function pointFromEvent(event) {
    const rect = layerRef.current.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  }

  function startDrag(event, state) {
    dragRef.current = { ...state, startX: event.clientX, startY: event.clientY, moved: false, key: "drag:" + Date.now() };
    layerRef.current.setPointerCapture(event.pointerId);
  }

  function onBlockPointerDown(event, block) {
    if (tool !== "select" || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    let ids;
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      ids = selection.includes(block.id) ? selection.filter((id) => id !== block.id) : [...selection, block.id];
    } else {
      ids = selection.includes(block.id) ? selection : [block.id];
    }
    onSelect(ids);
    if (!ids.includes(block.id)) return;
    const starts = blocks.filter((item) => ids.includes(item.id)).map((item) => ({ id: item.id, x: item.x, y: item.y }));
    startDrag(event, { mode: "move", starts });
  }

  function onResizePointerDown(event, block) {
    event.stopPropagation();
    event.preventDefault();
    startDrag(event, { mode: "resize", id: block.id, w: block.w, h: block.h });
  }

  function onLayerPointerDown(event) {
    if (event.button !== 0) return;
    const point = pointFromEvent(event);
    if (tool === "text") {
      onCreateText(page.index, point.x, point.y);
    } else if (tool === "erase") {
      startDrag(event, { mode: "erase", origin: point });
      setDraft({ x: point.x, y: point.y, w: 0, h: 0 });
    } else {
      onSelect([]);
    }
  }

  function onLayerPointerMove(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startX) / zoom;
    const dy = (event.clientY - drag.startY) / zoom;
    if (drag.mode === "erase") {
      const point = pointFromEvent(event);
      setDraft({
        x: Math.min(point.x, drag.origin.x), y: Math.min(point.y, drag.origin.y),
        w: Math.abs(point.x - drag.origin.x), h: Math.abs(point.y - drag.origin.y),
      });
      return;
    }
    if (!drag.moved && Math.hypot(dx, dy) * zoom < 3) return;
    drag.moved = true;
    if (drag.mode === "move") {
      onChange((list) => list.map((block) => {
        const start = drag.starts.find((item) => item.id === block.id);
        return start ? { ...block, x: start.x + dx, y: start.y + dy } : block;
      }), drag.key);
    } else if (drag.mode === "resize") {
      onChange((list) => list.map((block) => {
        if (block.id !== drag.id) return block;
        return block.kind === "erase"
          ? { ...block, w: Math.max(2, drag.w + dx), h: Math.max(2, drag.h + dy) }
          : { ...block, w: Math.max(10, drag.w + dx) };
      }), drag.key);
    }
  }

  function onLayerPointerUp() {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.mode === "erase") {
      if (draft && draft.w > 2 && draft.h > 2) {
        const context = baseRef.current.getContext("2d", { willReadFrequently: true });
        onCreateErase(page.index, draft, readyScaleRef.current === pixelScale ? sampleBackground(context, pixelScale, draft) : [1, 1, 1]);
      }
      setDraft(null);
    }
  }

  const width = page.width * zoom;
  const height = page.height * zoom;
  const single = selection.length === 1;

  return (
    <div ref={wrapRef} className="relative mx-auto bg-white shadow-md" style={{ width, height }}>
      <canvas ref={baseRef} className="absolute inset-0" style={{ width, height }} />
      <canvas ref={overlayRef} className="absolute inset-0" style={{ width, height }} />
      <div
        ref={layerRef}
        className="absolute inset-0 select-none"
        style={{ cursor: tool === "text" ? "text" : tool === "erase" ? "crosshair" : "default", touchAction: "none" }}
        onPointerDown={onLayerPointerDown}
        onPointerMove={onLayerPointerMove}
        onPointerUp={onLayerPointerUp}
        onPointerCancel={onLayerPointerUp}
      >
        {blocks.map((block) => {
          const box = layouts.get(block.id).box;
          const selected = selection.includes(block.id);
          return (
            <div
              key={block.id}
              data-block-id={block.id}
              className={"absolute rounded-[1px] " + boxClass(block, selected, showBlocks)}
              style={{
                left: box.x * zoom - 1, top: box.y * zoom - 1,
                width: Math.max(box.w * zoom, 4) + 2, height: Math.max(box.h * zoom, 4) + 2,
                pointerEvents: tool === "select" ? "auto" : "none",
                cursor: selected ? "move" : "pointer",
              }}
              title={block.kind === "erase" ? "Zone masquée" : block.text.slice(0, 120)}
              onPointerDown={(event) => onBlockPointerDown(event, block)}
              onDoubleClick={() => onEditText(block.id)}
            >
              {selected && single && !block.deleted && (
                <div
                  className={"absolute bg-blue-600 border border-white " + (block.kind === "erase" ? "-right-1.5 -bottom-1.5 w-3 h-3 cursor-nwse-resize" : "-right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-5 cursor-ew-resize")}
                  title={block.kind === "erase" ? "Redimensionner" : "Largeur du bloc (retour à la ligne)"}
                  onPointerDown={(event) => onResizePointerDown(event, block)}
                />
              )}
            </div>
          );
        })}
        {draft && (
          <div
            className="absolute outline-dashed outline-1 outline-fuchsia-600 bg-fuchsia-500/15"
            style={{ left: draft.x * zoom, top: draft.y * zoom, width: draft.w * zoom, height: draft.h * zoom }}
          />
        )}
      </div>
      <div className="absolute -top-5 left-0 text-[11px] text-slate-500">Page {page.index + 1}</div>
    </div>
  );
}

export default memo(PageView);
