"use client";

// Remplacements sur tout le document : rechercher / remplacer classique, ou instruction libre traitée par l'IA.
import { useMemo, useState } from "react";
import { FaMagic, FaSearch } from "react-icons/fa";

const LETTER = "[\\p{L}\\p{N}_]";

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPattern({ find, caseSensitive, wholeWord }) {
  if (!find) return null;
  const core = escapeRegExp(find);
  const source = wholeWord ? `(?<!${LETTER})${core}(?!${LETTER})` : core;
  return new RegExp(source, "gu" + (caseSensitive ? "" : "i"));
}

function editableBlocks(blocks) {
  return blocks.filter((block) => block.kind === "text" && !block.deleted);
}

const inputClass = "w-full rounded border border-slate-300 px-2 py-1 text-sm text-slate-900";

export default function ReplacePanel({ blocks, state, setState, onSetTexts, onSelect, fetchAi }) {
  const [busy, setBusy] = useState(false);
  const update = (changes) => setState((current) => ({ ...current, ...changes }));
  const pattern = useMemo(() => buildPattern(state), [state]);

  const matches = useMemo(() => {
    if (!pattern) return { count: 0, blocks: 0 };
    let count = 0;
    let touched = 0;
    for (const block of editableBlocks(blocks)) {
      const found = block.text.match(pattern)?.length || 0;
      count += found;
      if (found) touched += 1;
    }
    return { count, blocks: touched };
  }, [blocks, pattern]);

  function replaceAll() {
    if (!pattern || !matches.count) return;
    const before = new Map(blocks.map((block) => [block.id, block.text]));
    const texts = {};
    for (const block of editableBlocks(blocks)) {
      const next = block.text.replace(pattern, () => state.replace);
      if (next !== block.text) texts[block.id] = next;
    }
    onSetTexts(texts);
    update({ result: summarize(texts, before, matches.count + " remplacement" + (matches.count > 1 ? "s" : "") + " effectué" + (matches.count > 1 ? "s" : "") + ".") });
  }

  function summarize(texts, before, message) {
    const changes = Object.entries(texts).map(([id, text]) => {
      const block = blocks.find((item) => item.id === id);
      return { id, page: block.page + 1, before: before.get(id), after: text };
    });
    return { message, changes };
  }

  async function askAi() {
    const instruction = state.prompt.trim();
    if (!instruction || busy) return;
    setBusy(true);
    update({ result: null });
    try {
      const list = editableBlocks(blocks);
      const response = await fetchAi({
        instruction,
        blocks: list.map((block, index) => ({ i: index, p: block.page + 1, t: block.text })),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "L'IA n'a pas pu traiter la demande.");
      const texts = {};
      for (const edit of data.edits || []) {
        const block = list[edit.i];
        if (block) texts[block.id] = edit.t;
      }
      const before = new Map(list.map((block) => [block.id, block.text]));
      if (Object.keys(texts).length) onSetTexts(texts);
      update({ result: summarize(texts, before, data.message || (Object.keys(texts).length ? "Modifications appliquées." : "Aucune modification.")) });
    } catch (problem) {
      update({ result: { error: problem.message || "Erreur inconnue." } });
    } finally {
      setBusy(false);
    }
  }

  const result = state.result;
  return (
    <>
      <section className="border-b border-slate-200 px-4 py-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <FaSearch /> Rechercher et remplacer
        </h3>
        <div className="flex flex-col gap-2">
          <input className={inputClass} placeholder="Rechercher" value={state.find} onChange={(event) => update({ find: event.target.value })} />
          <input
            className={inputClass}
            placeholder="Remplacer par"
            value={state.replace}
            onChange={(event) => update({ replace: event.target.value })}
            onKeyDown={(event) => { if (event.key === "Enter") replaceAll(); }}
          />
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={state.caseSensitive} onChange={(event) => update({ caseSensitive: event.target.checked })} />
              Respecter la casse
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={state.wholeWord} onChange={(event) => update({ wholeWord: event.target.checked })} />
              Mot entier
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              {state.find ? `${matches.count} occurrence${matches.count > 1 ? "s" : ""}` + (matches.count ? ` dans ${matches.blocks} bloc${matches.blocks > 1 ? "s" : ""}` : "") : ""}
            </span>
            <button
              type="button"
              onClick={replaceAll}
              disabled={!matches.count}
              className="rounded bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Tout remplacer
            </button>
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200 px-4 py-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <FaMagic /> Demander à l&apos;IA
        </h3>
        <textarea
          rows={3}
          className={inputClass + " resize-y"}
          placeholder="Ex. : remplace la date du séjour par le 12 mars 2027 partout, mets le nom du destinataire en majuscules…"
          value={state.prompt}
          onChange={(event) => update({ prompt: event.target.value })}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) askAi(); }}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] leading-snug text-slate-500">Le texte du PDF est envoyé à OpenAI.</span>
          <button
            type="button"
            onClick={askAi}
            disabled={busy || !state.prompt.trim()}
            className="shrink-0 rounded bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "L'IA travaille…" : "Appliquer"}
          </button>
        </div>
      </section>

      {result && (
        <section className="border-b border-slate-200 px-4 py-3">
          {result.error ? (
            <p className="rounded border border-red-300 bg-red-50 px-2 py-1.5 text-xs text-red-900">{result.error}</p>
          ) : (
            <>
              <p className="text-xs text-slate-700">{result.message}</p>
              {result.changes.length > 0 && (
                <>
                  <ul className="mt-2 flex max-h-64 flex-col gap-1.5 overflow-auto">
                    {result.changes.map((change) => (
                      <li key={change.id}>
                        <button
                          type="button"
                          onClick={() => onSelect([change.id])}
                          className="w-full rounded border border-slate-200 px-2 py-1 text-left text-xs hover:bg-slate-50"
                          title="Afficher ce bloc"
                        >
                          <span className="text-slate-400">p. {change.page} · </span>
                          <span className="text-slate-400 line-through">{change.before}</span>
                          <span className="block text-slate-900">{change.after || "(vidé)"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[11px] text-slate-500">Ctrl+Z annule l&apos;ensemble de ces modifications.</p>
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
