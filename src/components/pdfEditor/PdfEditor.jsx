"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { PDFDocument } from "pdf-lib";
import {
  FaDownload, FaEraser, FaEye, FaFileUpload, FaFont, FaMousePointer, FaRedo, FaSearchMinus, FaSearchPlus, FaUndo,
} from "react-icons/fa";
import { buildBlocks, extractDocument, openPdf } from "@/src/lib/pdfEditor/extract";
import { FontRegistry } from "@/src/lib/pdfEditor/fonts";
import { exportPdf } from "@/src/lib/pdfEditor/exportPdf";
import { dashboardFetch } from "@/src/lib/dashboardFetch";
import ReplacePanel from "./ReplacePanel";
import {
  canRestructure, isModified, makeEraseBlock, makeNewTextBlock, mergeBlocks, revertBlock, splitIntoLines, splitIntoSegments,
} from "@/src/lib/pdfEditor/blocks";
import PageView from "./PageView";
import Inspector from "./Inspector";

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

// Historique des blocs : chaque modification est annulable ; une saisie continue ou un glisser comptent pour une seule étape.
function historyReducer(state, action) {
  switch (action.type) {
    case "reset":
      return { blocks: action.blocks, past: [], future: [], lastKey: null, lastTime: 0 };
    case "apply": {
      const blocks = action.fn(state.blocks);
      if (blocks === state.blocks) return state;
      const now = Date.now();
      const merge = action.key && action.key === state.lastKey && now - state.lastTime < 2000;
      return {
        blocks,
        past: merge ? state.past : [...state.past.slice(-199), state.blocks],
        future: [],
        lastKey: action.key || null,
        lastTime: now,
      };
    }
    case "undo":
      if (!state.past.length) return state;
      return { blocks: state.past[state.past.length - 1], past: state.past.slice(0, -1), future: [state.blocks, ...state.future], lastKey: null, lastTime: 0 };
    case "redo":
      if (!state.future.length) return state;
      return { blocks: state.future[0], past: [...state.past, state.blocks], future: state.future.slice(1), lastKey: null, lastTime: 0 };
    default:
      return state;
  }
}

function ToolButton({ active, onClick, title, children, disabled }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={"inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 "
        + (active ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-200")}
    >
      {children}
    </button>
  );
}

function reflowText(text) {
  return text.split("\n").reduce((out, line) => {
    const trimmed = line.trim();
    if (!out) return trimmed;
    if (!trimmed) return out;
    // Mot coupé en fin de ligne ("infor-\nmation") : on recolle sans espace.
    if (/[a-zà-ÿ]-$/i.test(out) && /^[a-zà-ÿ]/.test(trimmed)) return out.slice(0, -1) + trimmed;
    return out + " " + trimmed;
  }, "");
}

export default function PdfEditor() {
  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState("");
  const [fontsVersion, setFontsVersion] = useState(0);
  const [history, dispatch] = useReducer(historyReducer, { blocks: [], past: [], future: [], lastKey: null, lastTime: 0 });
  const [samples, setSamples] = useState({});
  const [selection, setSelection] = useState([]);
  const [tool, setTool] = useState("select");
  const [zoom, setZoom] = useState(1.25);
  const [showBlocks, setShowBlocks] = useState(true);
  const [grouping, setGrouping] = useState("lines");
  const [assistant, setAssistant] = useState({ find: "", replace: "", caseSensitive: false, wholeWord: false, prompt: "", result: null });
  const [showOriginal, setShowOriginal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const registryRef = useRef(null);
  const textRef = useRef(null);
  const fileInputRef = useRef(null);
  const blocks = history.blocks;
  const registry = registryRef.current;

  const dirty = useMemo(() => blocks.some(isModified), [blocks]);
  const selected = useMemo(() => blocks.filter((block) => selection.includes(block.id)), [blocks, selection]);

  // Regroupement par page en réutilisant les tableaux inchangés, pour ne redessiner que les pages touchées.
  const groupsRef = useRef([]);
  const pageBlocks = useMemo(() => {
    if (!doc) return [];
    const groups = doc.pages.map(() => []);
    for (const block of blocks) groups[block.page]?.push(block);
    const previous = groupsRef.current;
    const result = groups.map((group, index) => {
      const old = previous[index];
      return old && old.length === group.length && old.every((block, i) => block === group[i]) ? old : group;
    });
    groupsRef.current = result;
    return result;
  }, [doc, blocks]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function loadFile(file) {
    if (!file) return;
    if (dirty && !window.confirm("Abandonner les modifications du document en cours ?")) return;
    setError("");
    setLoading({ label: "Lecture du PDF…", progress: 0 });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = await openPdf(bytes);
      const extracted = await extractDocument(pdf, (progress) => setLoading({ label: "Analyse des pages…", progress }), grouping);
      setLoading({ label: "Préparation des polices…", progress: 1 });
      const nextRegistry = new FontRegistry(() => setFontsVersion((version) => version + 1));
      await nextRegistry.init();
      for (const [name, info] of extracted.fonts) await nextRegistry.addPdfFont(name, info.font, info.samples);
      let encrypted = false;
      try {
        encrypted = (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).isEncrypted;
      } catch {
        encrypted = true;
      }
      doc?.pdf.destroy();
      registryRef.current = nextRegistry;
      groupsRef.current = [];
      setDoc({ name: file.name, bytes, pdf, pages: extracted.pages, lines: extracted.lines, rotated: extracted.rotated, encrypted });
      dispatch({ type: "reset", blocks: extracted.blocks });
      setAssistant((current) => ({ ...current, result: null }));
      setSamples({});
      setSelection([]);
      setTool("select");
      setFontsVersion((version) => version + 1);
    } catch (problem) {
      console.error(problem);
      setError(problem?.name === "PasswordException"
        ? "Ce PDF est protégé par un mot de passe : il ne peut pas être ouvert ici."
        : "Impossible de lire ce fichier. Vérifiez qu'il s'agit bien d'un PDF.");
    } finally {
      setLoading(null);
    }
  }

  // Découpage du texte : une ligne par bloc, ou des paragraphes regroupés.
  function changeGrouping(mode) {
    if (mode === grouping) return;
    if (doc && dirty && !window.confirm("Changer le découpage annule les modifications en cours. Continuer ?")) return;
    setGrouping(mode);
    if (!doc) return;
    groupsRef.current = [];
    dispatch({ type: "reset", blocks: doc.lines.flatMap((lines, index) => buildBlocks(index, lines, mode)) });
    setAssistant((current) => ({ ...current, result: null }));
    setSamples({});
    setSelection([]);
  }

  const apply = useCallback((fn, key) => dispatch({ type: "apply", fn, key }), []);
  const patchBlocks = useCallback((ids, changes, key) => {
    apply((list) => list.map((block) => (ids.includes(block.id) ? { ...block, ...changes } : block)), key);
  }, [apply]);
  // Plusieurs textes modifiés d'un coup (remplacement, IA) : une seule étape d'annulation.
  const setTexts = useCallback((texts) => {
    apply((list) => list.map((block) => (Object.hasOwn(texts, block.id) ? { ...block, text: texts[block.id] } : block)));
  }, [apply]);
  const fetchAi = useCallback(async (payload) => {
    try {
      return await dashboardFetch("/api/editpdf/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error("L'IA est réservée aux comptes ColoCrew : connectez-vous d'abord au dashboard (/dashboard), puis revenez ici.");
    }
  }, []);
  // Sélectionne un bloc et le fait apparaître à l'écran (depuis la liste des modifications).
  const revealBlock = useCallback((ids) => {
    setSelection(ids);
    requestAnimationFrame(() => {
      document.querySelector('[data-block-id="' + ids[0] + '"]')?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }, []);
  const onSamples = useCallback((found) => setSamples((current) => ({ ...current, ...found })), []);
  const onSelect = useCallback((ids) => setSelection(ids), []);
  const onEditText = useCallback((id) => {
    setSelection([id]);
    setTimeout(() => textRef.current?.focus(), 0);
  }, []);

  const defaultFontKey = useMemo(() => {
    if (!registry) return "std:Helvetica";
    const counts = new Map();
    for (const block of blocks) {
      if (block.kind === "text" && registry.usable(block.fontKey)) counts.set(block.fontKey, (counts.get(block.fontKey) || 0) + block.text.length);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "std:Helvetica";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, blocks.length, fontsVersion]);

  const onCreateText = useCallback((page, x, y) => {
    const block = makeNewTextBlock(page, x, y, defaultFontKey);
    apply((list) => [...list, block]);
    setTool("select");
    onEditText(block.id);
    setTimeout(() => textRef.current?.select(), 0);
  }, [apply, defaultFontKey, onEditText]);

  const onCreateErase = useCallback((page, rect, color) => {
    const block = makeEraseBlock(page, rect, color);
    apply((list) => [...list, block]);
    setSelection([block.id]);
  }, [apply]);

  const removeSelection = useCallback(() => {
    if (!selection.length) return;
    apply((list) => list
      .filter((block) => !(selection.includes(block.id) && (block.kind === "erase" || !block.origin)))
      .map((block) => (selection.includes(block.id) ? { ...block, deleted: true } : block)));
    setSelection((ids) => ids.filter((id) => blocks.some((block) => block.id === id && block.origin && block.kind === "text")));
  }, [apply, selection, blocks]);

  function replaceBlock(block, replacements) {
    apply((list) => list.flatMap((item) => (item.id === block.id ? replacements : [item])));
    setSelection(replacements.map((item) => item.id));
  }

  const single = selected.length === 1 ? selected[0] : null;
  const actions = {
    remove: removeSelection,
    restore: () => single && patchBlocks([single.id], { deleted: false }),
    revert: () => single && apply((list) => list.map((block) => (block.id === single.id ? revertBlock(block) : block))),
    reflow: () => single && patchBlocks([single.id], { text: reflowText(single.text) }),
    splitLines: () => single && canRestructure(single) && replaceBlock(single, splitIntoLines(single)),
    splitSegments: () => single && canRestructure(single) && replaceBlock(single, splitIntoSegments(single)),
    merge: () => {
      if (selected.length < 2 || !selected.every(canRestructure)) return;
      const merged = mergeBlocks(selected);
      const ids = new Set(selected.map((block) => block.id));
      apply((list) => {
        const index = list.findIndex((block) => ids.has(block.id));
        const rest = list.filter((block) => !ids.has(block.id));
        rest.splice(Math.min(index, rest.length), 0, merged);
        return rest;
      });
      setSelection([merged.id]);
    },
  };

  // Raccourcis clavier.
  useEffect(() => {
    function onKey(event) {
      if (!doc) return;
      const target = event.target;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      const historyField = target.dataset?.history === "1";
      const mod = event.ctrlKey || event.metaKey;
      if (mod && (!typing || historyField)) {
        const key = event.key.toLowerCase();
        if (key === "z") { event.preventDefault(); dispatch({ type: event.shiftKey ? "redo" : "undo" }); return; }
        if (key === "y") { event.preventDefault(); dispatch({ type: "redo" }); return; }
      }
      if (typing) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selection.length) {
        event.preventDefault();
        removeSelection();
      } else if (event.key === "Escape") {
        setSelection([]);
        setTool("select");
      } else if (event.key.startsWith("Arrow") && selection.length) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        apply((list) => list.map((block) => (selection.includes(block.id) ? { ...block, x: block.x + dx, y: block.y + dy } : block)), "nudge:" + selection.join(","));
      } else if (event.key === "Enter" && selection.length === 1) {
        event.preventDefault();
        onEditText(selection[0]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, selection, removeSelection, apply, onEditText]);

  async function download() {
    if (!doc || !registry) return;
    setExporting(true);
    setError("");
    try {
      // Attendre les polices de remplacement encore en cours de téléchargement.
      await Promise.all(registry.list().map((entry) => entry.fallbackPromise).filter(Boolean));
      const output = await exportPdf({ bytes: doc.bytes, pages: doc.pages, blocks, registry, samples });
      const url = URL.createObjectURL(new Blob([output], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = doc.name.replace(/\.pdf$/i, "") + "-modifie.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (problem) {
      console.error(problem);
      setError("L'export a échoué : " + (problem?.message || "erreur inconnue"));
    } finally {
      setExporting(false);
    }
  }

  function changeZoom(direction) {
    const index = ZOOMS.findIndex((value) => value >= zoom - 0.001);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (index === -1 ? ZOOMS.length - 1 : index) + direction))];
    setZoom(next);
  }

  function onDrop(event) {
    event.preventDefault();
    setDragOver(false);
    const file = [...(event.dataTransfer?.files || [])].find((item) => item.type === "application/pdf" || /\.pdf$/i.test(item.name));
    if (file) loadFile(file);
  }

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="application/pdf,.pdf"
      className="hidden"
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        loadFile(file);
      }}
    />
  );

  return (
    <div
      className="flex h-[calc(100vh-100px)] flex-col bg-slate-100 md:h-[calc(100vh-108px)] lg:h-[calc(100vh-114px)]"
      onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      {fileInput}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-300 bg-white px-3 py-2">
        <ToolButton onClick={() => fileInputRef.current?.click()} title="Ouvrir un PDF">
          <FaFileUpload /> Ouvrir
        </ToolButton>
        {doc && (
          <>
            <span className="mx-2 h-5 w-px bg-slate-300" />
            <ToolButton active={tool === "select"} onClick={() => setTool("select")} title="Sélectionner, déplacer (Échap)">
              <FaMousePointer /> Sélection
            </ToolButton>
            <ToolButton active={tool === "text"} onClick={() => setTool("text")} title="Cliquer sur la page pour ajouter un texte">
              <FaFont /> Texte
            </ToolButton>
            <ToolButton active={tool === "erase"} onClick={() => setTool("erase")} title="Tracer un rectangle pour masquer une zone">
              <FaEraser /> Masquer
            </ToolButton>
            <span className="mx-2 h-5 w-px bg-slate-300" />
            <ToolButton onClick={() => dispatch({ type: "undo" })} disabled={!history.past.length} title="Annuler (Ctrl+Z)"><FaUndo /></ToolButton>
            <ToolButton onClick={() => dispatch({ type: "redo" })} disabled={!history.future.length} title="Rétablir (Ctrl+Y)"><FaRedo /></ToolButton>
            <span className="mx-2 h-5 w-px bg-slate-300" />
            <ToolButton onClick={() => changeZoom(-1)} title="Dézoomer"><FaSearchMinus /></ToolButton>
            <span className="w-11 text-center text-xs tabular-nums text-slate-600">{Math.round(zoom * 100)} %</span>
            <ToolButton onClick={() => changeZoom(1)} title="Zoomer"><FaSearchPlus /></ToolButton>
            <span className="mx-2 h-5 w-px bg-slate-300" />
            <select
              value={grouping}
              onChange={(event) => changeGrouping(event.target.value)}
              className="mr-3 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-700"
              title="Découpage du texte en blocs"
            >
              <option value="lines">Ligne par ligne</option>
              <option value="paragraphs">Par paragraphes</option>
            </select>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
              <input type="checkbox" checked={showBlocks} onChange={(event) => setShowBlocks(event.target.checked)} />
              Afficher les blocs
            </label>
            <button
              type="button"
              className={"ml-2 inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium " + (showOriginal ? "bg-slate-800 text-white" : "text-slate-700 hover:bg-slate-200")}
              onPointerDown={() => setShowOriginal(true)}
              onPointerUp={() => setShowOriginal(false)}
              onPointerLeave={() => setShowOriginal(false)}
              title="Maintenir pour voir le PDF d'origine"
            >
              <FaEye /> Original
            </button>
            <div className="ml-auto flex items-center gap-3">
              <span className="max-w-[240px] truncate text-xs text-slate-500" title={doc.name}>{doc.name}</span>
              <button
                type="button"
                onClick={download}
                disabled={exporting}
                className="inline-flex items-center gap-2 rounded bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <FaDownload /> {exporting ? "Export…" : "Télécharger le PDF"}
              </button>
            </div>
          </>
        )}
      </div>

      {error && (
        <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
          <button type="button" className="text-xs underline" onClick={() => setError("")}>Fermer</button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {loading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70">
            <div className="w-72 rounded-lg bg-white p-4 shadow-lg">
              <p className="mb-2 text-sm text-slate-700">{loading.label}</p>
              <div className="h-1.5 overflow-hidden rounded bg-slate-200">
                <div className="h-full bg-blue-600 transition-all" style={{ width: Math.round(loading.progress * 100) + "%" }} />
              </div>
            </div>
          </div>
        )}

        {!doc ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={"flex w-full max-w-xl flex-col items-center gap-3 rounded-xl border-2 border-dashed bg-white px-8 py-14 text-center transition "
                + (dragOver ? "border-blue-500 bg-blue-50" : "border-slate-300 hover:border-blue-400")}
            >
              <FaFileUpload size={36} className="text-blue-600" />
              <span className="text-lg font-semibold text-slate-800">Déposez un PDF ici ou cliquez pour choisir</span>
              <span className="max-w-md text-sm text-slate-500">
                Retouches de texte en gardant les polices, déplacement et suppression de blocs, masquage de zones.
                Le fichier reste dans votre navigateur : il n&apos;est envoyé nulle part.
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className={"min-w-0 flex-1 overflow-auto px-6 py-8 " + (dragOver ? "outline-2 outline-dashed outline-blue-500" : "")}>
              <div className="flex flex-col items-center gap-10">
                {doc.pages.map((page) => (
                  <PageView
                    key={doc.name + page.index}
                    pdf={doc.pdf}
                    page={page}
                    zoom={zoom}
                    blocks={pageBlocks[page.index] || []}
                    registry={registry}
                    fontsVersion={fontsVersion}
                    samples={samples}
                    selection={selection}
                    tool={tool}
                    showBlocks={showBlocks}
                    showOriginal={showOriginal}
                    onSelect={onSelect}
                    onChange={apply}
                    onCreateText={onCreateText}
                    onCreateErase={onCreateErase}
                    onSamples={onSamples}
                    onEditText={onEditText}
                  />
                ))}
              </div>
            </div>
            <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-300 bg-white">
              <Inspector
                key={selection.join(",")}
                doc={doc}
                blocks={blocks}
                selected={selected}
                registry={registry}
                samples={samples}
                textRef={textRef}
                onPatch={patchBlocks}
                actions={actions}
                fontsVersion={fontsVersion}
                tools={(
                  <ReplacePanel
                    blocks={blocks}
                    state={assistant}
                    setState={setAssistant}
                    onSetTexts={setTexts}
                    onSelect={revealBlock}
                    fetchAi={fetchAi}
                  />
                )}
              />
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
