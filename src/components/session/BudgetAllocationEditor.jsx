"use client";

import { useState } from "react";
import { FaPlus, FaTrashAlt } from "react-icons/fa";
import { buttonPrimary, buttonSecondary, Card, inputClass, labelClass } from "@/src/components/espace/ui";
import { budgetPostIdentity, budgetPostPayer, formatBudgetAmount, isDirectionBudgetPost, MAX_SESSION_BUDGET_POSTS, SUGGESTED_BUDGET_POSTS } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem } from "./SessionOperationsUi";

const postName = (value) => String(value).trim().toLocaleLowerCase("fr");
const editablePost = (post) => ({ ...post, paidBy: budgetPostPayer(post), amount: String(post.amountCents / 100) });
const initialPost = (label = "", paidBy = "direction") => ({ id: crypto.randomUUID(), label, amount: "", paidBy });
const costSuggestion = (line, projection) => Math.max(projection.people > 0 ? line.totalCents : line.plannedCents, 0);
const amountCents = (input) => Math.round((Number(String(input).replace(",", ".")) || 0) * 100);
const columnGrid = "grid min-w-0 items-start gap-2 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(7rem,auto)]";
const compactInput = inputClass + " !py-2 !text-sm";

function importProduction(draft, projection) {
  const rows = [...draft];
  const names = new Set(rows.map((post) => postName(post.label)));
  for (const line of projection?.model?.lines || []) {
    if (rows.some((post) => post.productionKey === line.key)) continue;
    const base = line.label.trim().slice(0, 72) || "Dépense";
    const matches = rows.filter((post) => !post.productionKey && postName(post.label) === postName(base));
    if (matches.length) {
      for (const row of matches) rows[rows.indexOf(row)] = { ...row, productionKey: line.key };
      continue;
    }
    if (rows.length >= MAX_SESSION_BUDGET_POSTS) break;
    let label = base;
    let suffix = 2;
    while (names.has(postName(label))) label = base + " (" + suffix++ + ")";
    names.add(postName(label));
    // Le payeur choisi dans la Production : siège, ou enveloppe de la direction.
    rows.push({ ...initialPost(label, line.paidBy === "direction" ? "direction" : "office"), amount: String(costSuggestion(line, projection) / 100), productionKey: line.key });
  }
  return rows;
}

export default function BudgetAllocationEditor({ url, data, prepareFor, onSave, onCancel }) {
  const { projection, directors = [], expenses } = data;
  const [revision] = useState(data.revision);
  const [assignmentId, setAssignmentId] = useState(() => {
    const requested = directors.find((item) => item.id === prepareFor);
    const saved = directors.find((item) => item.id === data.assignmentId);
    return requested?.id || saved?.id || (directors.length === 1 ? directors[0].id : "");
  });
  const [draft, setDraft] = useState(() => {
    const initial = data.posts.map(editablePost);
    return !initial.length || prepareFor ? importProduction(initial, projection) : initial;
  });
  const [state, setState] = useState({ busy: false, error: "" });
  const usedPosts = new Set(expenses.map((expense) => expense.postId));
  const forecast = new Map((projection?.model?.lines || []).map((line) => [line.key, line]));
  const grant = draft.filter(isDirectionBudgetPost).reduce((sum, post) => sum + amountCents(post.amount), 0);
  const headOffice = draft.filter((post) => !isDirectionBudgetPost(post)).reduce((sum, post) => sum + amountCents(post.amount), 0);
  const updatePost = (id, patch) => setDraft((previous) => previous.map((post) => post.id === id ? { ...post, ...patch } : post));

  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    setState({ busy: true, error: "" });
    try {
      await updateSessionResource(url, { action: "budget", revision, assignmentId, posts: draft });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  return (
    <Card>
      <h3 className="mb-3 text-lg font-bold text-[#24173D]">Répartition du budget</h3>
      <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={state.busy} className="min-w-0 space-y-3">
          {directors.length > 0 && (
            <label className="block max-w-sm">
              <span className={labelClass}>Direction référente</span>
              <select value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)} className={compactInput}>
                <option value="">Choisir parmi les personnes affectées</option>
                {directors.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.role}</option>)}
              </select>
            </label>
          )}
          {draft.length > 0 && (
            <div className="rounded-xl border border-[#ece3f3]">
              <div aria-hidden="true" className={columnGrid + " hidden rounded-t-xl bg-[#f8f4fa] px-3 py-2 text-sm font-bold text-[#584369] sm:grid"}>
                <span>Poste</span><span>Réglé par</span><span>Enveloppe (€)</span><span />
              </div>
              <div className="divide-y divide-[#ece3f3]">
                {draft.map((post, index) => {
                  const line = forecast.get(post.productionKey);
                  const used = usedPosts.has(post.id);
                  const other = { ...post, paidBy: post.paidBy === "office" ? "direction" : "office" };
                  const counterpart = draft.find((row) => row.id !== post.id && budgetPostIdentity(row) === budgetPostIdentity(other));
                  const taken = draft.filter((row) => row.id !== post.id && (row === counterpart || (line && row.productionKey === line.key)))
                    .reduce((sum, row) => sum + amountCents(row.amount), 0);
                  const suggestion = line ? Math.max(costSuggestion(line, projection) - taken, 0) : 0;
                  const canShare = post.label.trim() && !counterpart && draft.length < MAX_SESSION_BUDGET_POSTS;
                  return (
                    <div key={post.id} className={columnGrid + " p-3"}>
                      <label className="min-w-0">
                        <span className={labelClass + " sm:sr-only"}>Poste</span>
                        <input value={post.label} onChange={(event) => updatePost(post.id, { label: event.target.value })} maxLength={80} required className={compactInput} />
                        {line && <span className="mt-1 block text-xs text-[#6b5c7b]">{projection.people > 0 ? line.formula : line.plannedFormula}</span>}
                      </label>
                      <label className="min-w-0">
                        <span className={labelClass + " sm:sr-only"}>Réglé par</span>
                        <select value={post.paidBy} disabled={used} onChange={(event) => updatePost(post.id, { paidBy: event.target.value })} className={compactInput}>
                          <option value="office">Siège</option>
                          <option value="direction">Direction</option>
                        </select>
                      </label>
                      <div className="min-w-0">
                        <label>
                          <span className={labelClass + " sm:sr-only"}>{post.paidBy === "office" ? "Montant siège (€)" : "Montant accordé (€)"}</span>
                          <input value={post.amount} onChange={(event) => updatePost(post.id, { amount: event.target.value })} inputMode="decimal" maxLength={9} required className={compactInput + " tabular-nums"} />
                        </label>
                        {line && <button type="button" className="mt-1 text-left text-xs font-bold text-[#9c2a59] underline" onClick={() => updatePost(post.id, { amount: String(suggestion / 100) })}>
                          Reprendre {formatBudgetAmount(suggestion)}
                        </button>}
                      </div>
                      <div className="flex items-center justify-start gap-1 sm:justify-end">
                        {canShare && <button type="button" aria-label={"Partager " + post.label} className="min-h-9 rounded-lg px-2 text-xs font-bold text-[#942957] hover:bg-[#f8edf4]" onClick={() => setDraft((items) => {
                          const share = { ...initialPost(post.label, other.paidBy), amount: "0", productionKey: post.productionKey };
                          return [...items.slice(0, index + 1), share, ...items.slice(index + 1)];
                        })}>Partager</button>}
                        {!used && <button type="button" className="grid size-9 place-items-center rounded-lg text-[#6b5c7b] hover:bg-red-50 hover:text-red-700" aria-label={"Retirer " + (post.label || "ce poste")} onClick={() => setDraft((items) => items.filter((item) => item.id !== post.id))}>
                          <FaTrashAlt aria-hidden="true" className="size-3" />
                        </button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {draft.length < MAX_SESSION_BUDGET_POSTS && <button type="button" className={buttonSecondary} onClick={() => setDraft((items) => [...items, initialPost()])}><FaPlus aria-hidden="true" className="size-3" /> Ajouter un poste</button>}
            {projection?.model && <button type="button" className={buttonSecondary} onClick={() => setDraft((items) => importProduction(items, projection))}>Importer les dépenses de Production</button>}
            {!draft.length && !projection?.model && <button type="button" className={buttonSecondary} onClick={() => setDraft(SUGGESTED_BUDGET_POSTS.map((label) => initialPost(label)))}>Proposer les postes habituels</button>}
          </div>
        </fieldset>
        <div className="flex flex-wrap justify-between gap-3 rounded-xl bg-[#f8f4fa] p-3 text-sm text-[#24173D]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p>Enveloppe siège <strong>{formatBudgetAmount(headOffice)}</strong></p>
            <p>Enveloppe direction <strong>{formatBudgetAmount(grant)}</strong></p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={state.busy} onClick={onCancel} className={buttonSecondary}>Annuler</button>
            <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Valider la répartition"}</button>
          </div>
        </div>
        <SessionProblem error={state.error} />
      </form>
    </Card>
  );
}
