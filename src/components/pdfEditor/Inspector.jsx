"use client";

import { useState } from "react";
import {
  FaAlignCenter, FaAlignJustify, FaAlignLeft, FaAlignRight, FaBold, FaItalic, FaTrash, FaUndoAlt,
} from "react-icons/fa";
import { canRestructure, isModified } from "@/src/lib/pdfEditor/blocks";
import { layoutBlock } from "@/src/lib/pdfEditor/layout";
import { fromHex, toHex } from "@/src/lib/pdfEditor/colors";

const SOURCE_GROUPS = [
  ["pdf", "Polices du PDF"],
  ["google", "Google Fonts"],
  ["upload", "Fichiers importés"],
  ["std", "Polices standard"],
];

function Section({ title, children }) {
  return (
    <section className="border-b border-slate-200 px-4 py-3">
      {title && <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>}
      {children}
    </section>
  );
}

function NumberField({ label, value, onChange, step = 0.5, min }) {
  const [draft, setDraft] = useState(null);
  return (
    <label className="flex flex-col gap-1 text-xs text-slate-600">
      {label}
      <input
        type="number"
        step={step}
        min={min}
        className="w-full rounded border border-slate-300 px-2 py-1 text-sm text-slate-900"
        value={draft ?? Math.round(value * 10) / 10}
        onChange={(event) => {
          setDraft(event.target.value);
          const number = parseFloat(event.target.value);
          if (Number.isFinite(number) && (min === undefined || number >= min)) onChange(number);
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

function Notice({ tone = "amber", children }) {
  const tones = {
    amber: "border-amber-300 bg-amber-50 text-amber-900",
    sky: "border-sky-300 bg-sky-50 text-sky-900",
    red: "border-red-300 bg-red-50 text-red-900",
  };
  return <p className={"mb-2 rounded border px-2 py-1.5 text-xs leading-snug " + tones[tone]}>{children}</p>;
}

function ActionButton({ children, onClick, disabled, title, danger }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={"rounded border px-2 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 "
        + (danger ? "border-red-300 text-red-700 hover:bg-red-50" : "border-slate-300 text-slate-700 hover:bg-slate-50")}
    >
      {children}
    </button>
  );
}

function FontControls({ block, registry, onPatch }) {
  const [googleName, setGoogleName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const entry = registry.get(block.fontKey);
  const entries = registry.list();

  async function run(task, failure) {
    setBusy(true);
    setMessage("");
    try {
      const key = await task();
      if (key) onPatch({ fontKey: key });
      else setMessage(failure);
    } catch {
      setMessage(failure);
    } finally {
      setBusy(false);
    }
  }

  const bold = (entry?.weight ?? 400) >= 600;
  const italic = Boolean(entry?.italic);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1">
        <select
          className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
          value={block.fontKey}
          onChange={(event) => onPatch({ fontKey: event.target.value })}
        >
          {!entry && <option value={block.fontKey}>Police inconnue</option>}
          {SOURCE_GROUPS.map(([source, label]) => {
            const list = entries.filter((item) => item.source === source);
            if (!list.length) return null;
            return (
              <optgroup key={source} label={label}>
                {list.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label.replace(/ \((police du PDF|Google Fonts|fichier|standard)\)$/, "")}
                    {item.source === "pdf" && !registry.usable(item.key) ? " — non réutilisable" : ""}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <button
          type="button" title="Gras" disabled={busy}
          className={"rounded border px-2 " + (bold ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-300 text-slate-600")}
          onClick={() => run(() => registry.variant(block.fontKey, bold ? 400 : 700, italic), "Pas de version " + (bold ? "normale" : "grasse") + " trouvée pour cette police.")}
        >
          <FaBold size={12} />
        </button>
        <button
          type="button" title="Italique" disabled={busy}
          className={"rounded border px-2 " + (italic ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-300 text-slate-600")}
          onClick={() => run(() => registry.variant(block.fontKey, entry?.weight ?? 400, !italic), "Pas de version " + (italic ? "droite" : "italique") + " trouvée pour cette police.")}
        >
          <FaItalic size={12} />
        </button>
      </div>
      <form
        className="flex gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const name = googleName.trim();
          if (!name) return;
          run(() => registry.loadGoogle(name, entry?.weight ?? 400, italic), "« " + name + " » est introuvable sur Google Fonts.");
        }}
      >
        <input
          className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
          placeholder="Police Google Fonts (ex. Montserrat)"
          value={googleName}
          onChange={(event) => setGoogleName(event.target.value)}
        />
        <button type="submit" disabled={busy} className="rounded border border-slate-300 px-2 text-xs hover:bg-slate-50">Charger</button>
      </form>
      <label className="cursor-pointer text-xs text-blue-700 hover:underline">
        Importer un fichier de police (.ttf, .otf)
        <input
          type="file" accept=".ttf,.otf,font/ttf,font/otf" className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) run(() => registry.addUpload(file), "Ce fichier de police est illisible.");
          }}
        />
      </label>
      {busy && <p className="text-xs text-slate-500">Chargement de la police…</p>}
      {message && <p className="text-xs text-red-700">{message}</p>}
    </div>
  );
}

function TextBlockPanel({ block, registry, samples, textRef, onPatch, actions }) {
  const layout = layoutBlock(block, registry, samples[block.id]);
  const modified = isModified(block);
  const effective = registry.get(layout.fontKey);
  const sampled = samples[block.id];
  const textColor = block.color ?? sampled?.color ?? [0, 0, 0];
  const coverColor = block.bg ?? sampled?.bg ?? [1, 1, 1];
  const status = block.deleted ? "Supprimé" : !block.origin ? "Ajouté" : modified ? "Modifié" : "D'origine";

  return (
    <>
      <Section>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Bloc de texte · page {block.page + 1}</h2>
          <span className={"rounded px-1.5 py-0.5 text-[11px] font-medium "
            + (block.deleted ? "bg-red-100 text-red-800" : modified ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-600")}>
            {status}
          </span>
        </div>
      </Section>

      {block.deleted ? (
        <Section>
          <p className="mb-2 text-sm text-slate-600">Ce bloc sera masqué dans le PDF exporté.</p>
          <ActionButton onClick={actions.restore}>Restaurer le bloc</ActionButton>
        </Section>
      ) : (
        <>
          <Section title="Texte">
            <textarea
              ref={textRef}
              data-history="1"
              rows={Math.min(12, Math.max(3, block.text.split("\n").length + 1))}
              className="w-full resize-y rounded border border-slate-300 px-2 py-1.5 text-sm leading-snug"
              value={block.text}
              onChange={(event) => onPatch({ text: event.target.value }, "text:" + block.id)}
            />
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              Chaque ligne correspond à une ligne du PDF. Une ligne trop longue passe à la ligne suivante.
            </p>
          </Section>

          {(layout.substituted || layout.missing?.length > 0 || layout.overflow || layout.mixedFontLines) && (
            <Section>
              {layout.substituted && (
                <Notice>
                  {layout.pending
                    ? "La police d'origine ne contient pas tous les caractères : recherche d'une police équivalente…"
                    : "La police d'origine ne contient pas tous les caractères nécessaires : les lignes modifiées utilisent « " + (effective?.label ?? "?") + " »."}
                </Notice>
              )}
              {layout.missing?.length > 0 && (
                <Notice tone="red">Caractères indisponibles, remplacés par « ? » : {layout.missing.join(" ")}</Notice>
              )}
              {layout.overflow && (
                <Notice tone="sky">Le texte prend plus de lignes qu&apos;à l&apos;origine : vérifiez qu&apos;il ne chevauche rien, ou utilisez « Recomposer ».</Notice>
              )}
              {layout.mixedFontLines && (
                <Notice tone="sky">Une ligne réécrite mélangeait plusieurs styles (gras, italique…) : elle n&apos;en garde qu&apos;un. « Scinder en segments » permet de modifier un seul mot.</Notice>
              )}
            </Section>
          )}

          <Section title="Police">
            <FontControls block={block} registry={registry} onPatch={onPatch} />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <NumberField label="Taille (pt)" value={block.size} min={1} onChange={(size) => onPatch({ size })} />
              <NumberField label="Interligne (pt)" value={block.lineHeight} min={1} onChange={(lineHeight) => onPatch({ lineHeight })} />
            </div>
            <div className="mt-3 flex items-center gap-1">
              {[["left", FaAlignLeft, "Gauche"], ["center", FaAlignCenter, "Centré"], ["right", FaAlignRight, "Droite"], ["justify", FaAlignJustify, "Justifié"]].map(([value, Icon, label]) => (
                <button
                  key={value} type="button" title={label}
                  className={"rounded border p-1.5 " + (block.align === value ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-300 text-slate-600 hover:bg-slate-50")}
                  onClick={() => onPatch({ align: value })}
                >
                  <Icon size={12} />
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
              <label className="flex flex-col gap-1">
                Couleur du texte
                <span className="flex items-center gap-1">
                  <input type="color" value={toHex(textColor)} onChange={(event) => onPatch({ color: fromHex(event.target.value) }, "color:" + block.id)} className="h-7 w-10 cursor-pointer" />
                  {block.color && block.origin && <button type="button" className="text-blue-700 hover:underline" onClick={() => onPatch({ color: null })}>auto</button>}
                </span>
              </label>
              <label className="flex flex-col gap-1">
                Couleur de masquage
                <span className="flex items-center gap-1">
                  <input type="color" value={toHex(coverColor)} onChange={(event) => onPatch({ bg: fromHex(event.target.value) }, "bg:" + block.id)} className="h-7 w-10 cursor-pointer" />
                  {block.bg && <button type="button" className="text-blue-700 hover:underline" onClick={() => onPatch({ bg: null })}>auto</button>}
                </span>
              </label>
            </div>
          </Section>

          <Section title="Position (pt, depuis le coin haut gauche)">
            <div className="grid grid-cols-3 gap-2">
              <NumberField label="X" value={block.x} onChange={(x) => onPatch({ x })} />
              <NumberField label="Y" value={block.y} onChange={(y) => onPatch({ y })} />
              <NumberField label="Largeur" value={block.w} min={5} onChange={(w) => onPatch({ w })} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Glisser le bloc pour le déplacer, la poignée de droite pour changer sa largeur. Flèches : 1 pt, Maj + flèches : 10 pt.</p>
          </Section>
        </>
      )}

      <Section title="Structure">
        <div className="grid grid-cols-2 gap-2">
          <ActionButton onClick={actions.reflow} disabled={block.deleted || !block.text.includes("\n")} title="Réunit les lignes en un seul paragraphe qui se recompose selon la largeur du bloc">Recomposer</ActionButton>
          <ActionButton onClick={actions.splitLines} disabled={!canRestructure(block) || block.origin.lines.length < 2} title="Un bloc par ligne">Scinder en lignes</ActionButton>
          <ActionButton onClick={actions.splitSegments} disabled={!canRestructure(block) || block.origin.lines.every((line) => line.segs.length < 2) && block.origin.lines.length < 2} title="Un bloc par morceau de texte (mot en gras, colonne…)">Scinder en segments</ActionButton>
          <ActionButton onClick={actions.revert} disabled={!block.origin || !modified} title="Revenir au texte et à la mise en forme d'origine">
            <span className="inline-flex items-center gap-1"><FaUndoAlt size={10} /> Rétablir</span>
          </ActionButton>
          {!block.deleted && (
            <ActionButton danger onClick={actions.remove}>
              <span className="inline-flex items-center gap-1"><FaTrash size={10} /> Supprimer</span>
            </ActionButton>
          )}
        </div>
        {block.origin && modified && !canRestructure(block) && (
          <p className="mt-2 text-[11px] text-slate-500">Rétablissez le bloc pour pouvoir le scinder ou le fusionner.</p>
        )}
      </Section>
    </>
  );
}

function EraseBlockPanel({ block, onPatch, actions }) {
  return (
    <>
      <Section>
        <h2 className="text-sm font-semibold text-slate-800">Zone masquée · page {block.page + 1}</h2>
        <p className="mt-1 text-xs text-slate-500">Recouvre tout ce qui se trouve dessous (texte, image, trait…).</p>
      </Section>
      <Section title="Apparence">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          Couleur
          <input type="color" value={toHex(block.color)} onChange={(event) => onPatch({ color: fromHex(event.target.value) }, "color:" + block.id)} className="h-7 w-10 cursor-pointer" />
        </label>
      </Section>
      <Section title="Position (pt)">
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="X" value={block.x} onChange={(x) => onPatch({ x })} />
          <NumberField label="Y" value={block.y} onChange={(y) => onPatch({ y })} />
          <NumberField label="Largeur" value={block.w} min={1} onChange={(w) => onPatch({ w })} />
          <NumberField label="Hauteur" value={block.h} min={1} onChange={(h) => onPatch({ h })} />
        </div>
      </Section>
      <Section>
        <ActionButton danger onClick={actions.remove}>
          <span className="inline-flex items-center gap-1"><FaTrash size={10} /> Retirer la zone</span>
        </ActionButton>
      </Section>
    </>
  );
}

function DocumentPanel({ doc, blocks, registry, tools }) {
  const fonts = registry.list().filter((entry) => entry.source === "pdf");
  const modified = blocks.filter(isModified).length;
  return (
    <>
      <Section>
        <h2 className="truncate text-sm font-semibold text-slate-800" title={doc.name}>{doc.name}</h2>
        <p className="mt-1 text-xs text-slate-500">
          {doc.pages.length} page{doc.pages.length > 1 ? "s" : ""} · {modified} modification{modified > 1 ? "s" : ""}
        </p>
      </Section>
      {tools}
      {(doc.encrypted || doc.rotated > 0) && (
        <Section>
          {doc.encrypted && <Notice tone="red">Ce PDF est protégé : l&apos;export peut être refusé ou illisible.</Notice>}
          {doc.rotated > 0 && <Notice tone="sky">{doc.rotated} morceau{doc.rotated > 1 ? "x" : ""} de texte incliné{doc.rotated > 1 ? "s" : ""} ne {doc.rotated > 1 ? "sont" : "est"} pas modifiable{doc.rotated > 1 ? "s" : ""} (masquage possible).</Notice>}
        </Section>
      )}
      <Section title="Polices du document">
        <ul className="flex flex-col gap-1.5">
          {fonts.map((entry) => {
            const fallback = entry.fallbackKey ? registry.get(entry.fallbackKey) : entry.stdMatch ? registry.get(entry.stdMatch) : null;
            return (
              <li key={entry.key} className="text-xs">
                <div className="font-medium text-slate-800">{entry.label.replace(" (police du PDF)", "")}</div>
                <div className={registry.usable(entry.key) ? "text-emerald-700" : "text-amber-700"}>
                  {registry.usable(entry.key)
                    ? "Intégrée, réutilisée telle quelle" + (entry.fallbackKey ? " (complétée par " + fallback.label + ")" : "")
                    : fallback ? "Remplacée par " + fallback.label : "Non réutilisable : un équivalent sera cherché"}
                </div>
              </li>
            );
          })}
          {!fonts.length && <li className="text-xs text-slate-500">Aucun texte détecté (document scanné ?).</li>}
        </ul>
      </Section>
      <Section title="Mode d'emploi">
        <ul className="list-disc space-y-1 pl-4 text-xs leading-snug text-slate-600">
          <li>Cliquez sur un texte pour le sélectionner, double-cliquez pour l&apos;éditer.</li>
          <li>Maj + clic pour sélectionner plusieurs blocs (fusion, suppression).</li>
          <li>Outil « Texte » : cliquez sur la page pour ajouter un texte.</li>
          <li>Outil « Masquer » : tracez un rectangle pour cacher une image, un trait, un logo…</li>
          <li>Suppr : supprimer · Ctrl+Z / Ctrl+Y : annuler / rétablir · Échap : désélectionner.</li>
        </ul>
        <p className="mt-2 text-[11px] leading-snug text-slate-500">
          Le texte remplacé est recouvert, pas effacé du fichier : il reste présent sous le masque (copier-coller, recherche).
          Ne vous en servez pas pour cacher une information confidentielle.
        </p>
      </Section>
    </>
  );
}

export default function Inspector({ doc, blocks, selected, registry, samples, textRef, onPatch, actions, tools }) {
  if (!selected.length) return <DocumentPanel doc={doc} blocks={blocks} registry={registry} tools={tools} />;
  if (selected.length > 1) {
    const mergeable = selected.every(canRestructure) && new Set(selected.map((block) => block.page)).size === 1;
    return (
      <>
        <Section>
          <h2 className="text-sm font-semibold text-slate-800">{selected.length} blocs sélectionnés</h2>
        </Section>
        <Section title="Structure">
          <div className="grid grid-cols-2 gap-2">
            <ActionButton onClick={actions.merge} disabled={!mergeable} title="Réunit les blocs en un seul paragraphe éditable">Fusionner</ActionButton>
            <ActionButton danger onClick={actions.remove}>Supprimer</ActionButton>
          </div>
          {!mergeable && <p className="mt-2 text-[11px] text-slate-500">La fusion demande des blocs d&apos;origine, non modifiés, sur la même page.</p>}
        </Section>
      </>
    );
  }
  const block = selected[0];
  const patch = (changes, key) => onPatch([block.id], changes, key);
  if (block.kind === "erase") return <EraseBlockPanel block={block} onPatch={patch} actions={actions} />;
  return <TextBlockPanel block={block} registry={registry} samples={samples} textRef={textRef} onPatch={patch} actions={actions} />;
}
