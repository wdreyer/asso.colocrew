"use client";

import { useState } from "react";
import { FaPlus, FaTrashAlt, FaUndo } from "react-icons/fa";
import { buttonPrimary, buttonSecondary, Card, inputClass, labelClass } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import { MAX_BUDGET_ROWS, directionPercent } from "@/src/lib/sessionBudgetRows";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem } from "./SessionOperationsUi";

/** "12,50" → 1250 ; une saisie vide ou invalide vaut 0. */
const cents = (text) => {
  const value = Number(String(text ?? "").trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
};
const euroText = (value) => (value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2).replace(".", ","));
const percentText = (value) => String(Math.round(value * 100) / 100).replace(".", ",");
const readPercent = (text) => Math.min(Math.max(Number(String(text ?? "").replace(",", ".")) || 0, 0), 100);
const cell = inputClass + " !px-2 !py-1.5 !text-sm text-right tabular-nums";
const COLUMNS = ["label", "total", "percent", "direction", "office"];

/** Montants d'une ligne du brouillon, selon ce qui a été saisi en dernier (pourcentage ou euros). */
function amounts(row) {
  const totalCents = row.auto ? row.planCents : cents(row.total);
  const directionCents = row.mode === "percent"
    ? Math.round((totalCents * readPercent(row.percent)) / 100)
    : Math.min(cents(row.direction), totalCents);
  return { totalCents, directionCents, officeCents: totalCents - directionCents };
}

/** Comme un tableur : la cellule modifiée garde la saisie, les autres se recalculent. */
function edit(row, field, value) {
  const next = { ...row, [field]: value };
  if (field === "total") next.auto = false;
  if (field === "percent") next.mode = "percent";
  if (field === "direction") next.mode = "amount";
  if (field === "office") {
    next.mode = "amount";
    next.direction = euroText(Math.max(amounts({ ...next, mode: "percent", percent: "0" }).totalCents - cents(value), 0));
  }
  return fill(next, field);
}

function fill(row, keep = "") {
  const { totalCents, directionCents, officeCents } = amounts(row);
  return {
    ...row,
    ...(keep !== "total" ? { total: euroText(totalCents) } : {}),
    ...(keep !== "percent" ? { percent: percentText(totalCents > 0 ? (directionCents / totalCents) * 100 : readPercent(row.percent)) } : {}),
    ...(keep !== "direction" ? { direction: euroText(directionCents) } : {}),
    ...(keep !== "office" ? { office: euroText(officeCents) } : {}),
  };
}

function draftRow(row) {
  return fill({
    id: row.id, label: row.label, productionKey: row.productionKey || "", auto: row.auto, planCents: row.planCents,
    formula: row.formula, total: euroText(row.totalCents), mode: row.split?.kind === "amount" ? "amount" : "percent",
    percent: percentText(directionPercent(row)), direction: euroText(row.directionCents),
    officePostId: row.officePostId, directionPostId: row.directionPostId,
  });
}

const newRow = () => fill({ id: crypto.randomUUID(), label: "", productionKey: "", auto: false, planCents: null, formula: "", total: "", mode: "percent", percent: "0", direction: "", office: "" });

function moveDown(event) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const [column, index] = event.currentTarget.dataset.cell.split(":");
  const next = document.querySelector(`[data-cell="${column}:${Number(index) + 1}"]`);
  if (next) {
    next.focus();
    next.select?.();
  } else {
    event.currentTarget.form?.querySelector("[type=submit]")?.focus();
  }
}

export default function BudgetAllocationEditor({ url, data, prepareFor, onSave, onCancel }) {
  const { directors = [], expenses, basis } = data;
  const [revision] = useState(data.revision);
  const [assignmentId, setAssignmentId] = useState(() => {
    const requested = directors.find((item) => item.id === prepareFor);
    const saved = directors.find((item) => item.id === data.assignmentId);
    return requested?.id || saved?.id || (directors.length === 1 ? directors[0].id : "");
  });
  const [draft, setDraft] = useState(() => (data.rows || []).map(draftRow));
  const [restorePlan, setRestorePlan] = useState(false);
  const [state, setState] = useState({ busy: false, error: "" });
  const usedPosts = new Set(expenses.filter((expense) => !["rejected", "cancelled"].includes(expense.status)).map((expense) => expense.postId));
  // Comparaison : enfants validés, puis chaque prévision à effectif choisi.
  const compare = [
    ...(data.current ? [{ key: "current", title: "Validés", sub: data.current.childCount + " enf.", data: data.current }] : []),
    ...(data.scenarios || []).map((scenario) => ({ key: "s" + scenario.childCount, title: "Prévu", sub: scenario.childCount + " enf.", data: scenario })),
  ];
  const removedCount = (data.removedKeys || []).length;
  const totals = draft.reduce((sum, row) => {
    const values = amounts(row);
    return { total: sum.total + values.totalCents, direction: sum.direction + values.directionCents, office: sum.office + values.officeCents };
  }, { total: 0, direction: 0, office: 0 });
  const change = (id, field, value) => setDraft((rows) => rows.map((row) => (row.id === id ? edit(row, field, value) : row)));
  const backToPlan = (id) => setDraft((rows) => rows.map((row) => (row.id === id ? fill({ ...row, auto: true }) : row)));

  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    setState({ busy: true, error: "" });
    try {
      const rows = draft.map((row) => {
        const values = amounts(row);
        return {
          id: row.id, label: row.label, auto: row.auto, total: (values.totalCents / 100).toFixed(2),
          split: row.mode === "percent" ? { kind: "percent", value: readPercent(row.percent) } : { kind: "amount", amount: (values.directionCents / 100).toFixed(2) },
        };
      });
      await updateSessionResource(url, { action: "budget", revision, assignmentId, rows, restorePlan });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-bold text-[#24173D]">Répartition du budget</h3>
        {basis && (
          <p className="text-sm text-[#6b5c7b]">
            Calcul du plan « {basis.name} » sur {basis.source === "final" ? "l’effectif final" : "l’effectif prévu"} : {basis.childCount} enfants, {basis.staffCount} adultes.
          </p>
        )}
      </div>
      <p className="mb-3 text-sm text-[#6b5c7b]">
        Tapez la part de la direction en % ou en euros : le siège prend le reste. Entrée passe à la ligne suivante.
        Les lignes du plan suivent leur calcul ; un total tapé à la main peut revenir au calcul avec <FaUndo aria-hidden="true" className="inline size-3" />.
      </p>
      <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={state.busy} className="min-w-0 space-y-3">
          {directors.length > 0 && (
            <label className="block max-w-sm">
              <span className={labelClass}>Direction référente</span>
              <select value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)} className={inputClass + " !py-2 !text-sm"}>
                <option value="">Choisir parmi les personnes affectées</option>
                {directors.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.role}</option>)}
              </select>
            </label>
          )}
          <div className="overflow-x-auto rounded-xl border border-[#ece3f3]">
            <table className="w-full min-w-[56rem] border-collapse text-sm">
              <thead className="bg-[#f8f4fa] text-left text-xs font-bold text-[#584369]">
                <tr>
                  <th scope="col" className="px-3 py-2">Poste</th>
                  <th scope="col" className="w-32 px-2 py-2 text-right">Total (€)</th>
                  <th scope="col" className="w-24 px-2 py-2 text-right">% direction</th>
                  <th scope="col" className="w-32 px-2 py-2 text-right">Direction (€)</th>
                  <th scope="col" className="w-32 px-2 py-2 text-right">Siège (€)</th>
                  {compare.map((column) => <th key={column.key} scope="col" className="w-28 bg-[#f1ebf6] px-2 py-2 text-right">{column.title}<span className="block font-normal">{column.sub}</span></th>)}
                  <th scope="col" className="w-10 px-2 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece3f3]">
                {draft.map((row, index) => {
                  const values = amounts(row);
                  const used = usedPosts.has(row.officePostId) || usedPosts.has(row.directionPostId);
                  const over = row.mode === "amount" && cents(row.direction) > values.totalCents;
                  const input = (field, props = {}) => (
                    <input value={row[field]} onChange={(event) => change(row.id, field, event.target.value)} onKeyDown={moveDown}
                      onFocus={(event) => event.target.select()} data-cell={field + ":" + index} inputMode="decimal" maxLength={10}
                      aria-label={({ total: "Total", percent: "Part de la direction en %", direction: "Montant direction", office: "Montant siège" })[field] + " · " + (row.label || "nouveau poste")}
                      className={cell} {...props} />
                  );
                  return (
                    <tr key={row.id} className="align-top hover:bg-[#fdf9fc]">
                      <td className="px-3 py-2">
                        <input value={row.label} onChange={(event) => change(row.id, "label", event.target.value)} onKeyDown={moveDown} data-cell={"label:" + index}
                          maxLength={80} required aria-label="Nom du poste" placeholder="Nom du poste" className={inputClass + " !px-2 !py-1.5 !text-sm"} />
                        {row.productionKey && (
                          <p className="mt-1 text-xs text-[#6b5c7b]">{row.auto ? row.formula || "Calcul du plan" : "Montant saisi · plan : " + formatBudgetAmount(row.planCents ?? 0)}</p>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-1">
                          {row.productionKey && !row.auto && row.planCents != null && (
                            <button type="button" title="Revenir au calcul du plan" aria-label={"Revenir au calcul du plan pour " + row.label} onClick={() => backToPlan(row.id)}
                              className="grid size-7 shrink-0 place-items-center rounded-lg text-[#9c2a59] hover:bg-[#f8edf4]"><FaUndo aria-hidden="true" className="size-3" /></button>
                          )}
                          {input("total", { className: cell + (row.auto ? " !bg-[#f6f1fa]" : "") })}
                        </div>
                      </td>
                      <td className="px-2 py-2">{input("percent", { maxLength: 6 })}</td>
                      <td className="px-2 py-2">
                        {input("direction", { className: cell + (row.mode === "amount" ? " font-bold" : "") })}
                        {over && <p className="mt-1 text-right text-xs font-bold text-red-700">Plus que le total</p>}
                      </td>
                      <td className="px-2 py-2">{input("office")}</td>
                      {compare.map((column) => (
                        <td key={column.key} className="bg-[#faf7fc] px-2 py-2 text-right text-xs tabular-nums text-[#6b5c7b]">{column.data.lines[row.productionKey] != null ? formatBudgetAmount(column.data.lines[row.productionKey]) : "—"}</td>
                      ))}
                      <td className="px-2 py-2">
                        {!used && (
                          <button type="button" className="grid size-8 place-items-center rounded-lg text-[#6b5c7b] hover:bg-red-50 hover:text-red-700"
                            aria-label={"Retirer " + (row.label || "ce poste")} onClick={() => setDraft((rows) => rows.filter((item) => item.id !== row.id))}>
                            <FaTrashAlt aria-hidden="true" className="size-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-[#e6dced] bg-[#f8f4fa] font-bold tabular-nums">
                <tr>
                  <th scope="row" className="px-3 py-2 text-left">Total</th>
                  <td className="px-2 py-2 text-right">{formatBudgetAmount(totals.total)}</td>
                  <td className="px-2 py-2 text-right">{totals.total > 0 ? percentText((totals.direction / totals.total) * 100) + " %" : ""}</td>
                  <td className="px-2 py-2 text-right text-[#9c2a59]">{formatBudgetAmount(totals.direction)}</td>
                  <td className="px-2 py-2 text-right text-[#644890]">{formatBudgetAmount(totals.office)}</td>
                  {compare.map((column) => <td key={column.key} className="bg-[#f1ebf6] px-2 py-2 text-right text-xs text-[#6b5c7b]">{formatBudgetAmount(column.data.totalCents)}</td>)}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {draft.length < MAX_BUDGET_ROWS && (
              <button type="button" className={buttonSecondary} onClick={() => setDraft((rows) => [...rows, newRow()])}>
                <FaPlus aria-hidden="true" className="size-3" /> Ajouter un poste
              </button>
            )}
            {removedCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-[#514361]">
                <input type="checkbox" checked={restorePlan} onChange={(event) => setRestorePlan(event.target.checked)} />
                Remettre les {removedCount} {removedCount > 1 ? "lignes retirées" : "ligne retirée"} du plan
              </label>
            )}
          </div>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={state.busy} onClick={onCancel} className={buttonSecondary}>Annuler</button>
          <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Valider la répartition"}</button>
        </div>
        <SessionProblem error={state.error} />
      </form>
    </Card>
  );
}
