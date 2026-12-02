
"use client";

import { useMemo, useState } from "react";
import { buttonPrimary, buttonSecondary, Card, inputClass, labelClass } from "@/src/components/espace/ui";
import { formatBudgetAmount, isDirectionBudgetPost, MAX_SESSION_BUDGET_POSTS, SUGGESTED_BUDGET_POSTS } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem } from "./SessionOperationsUi";

const postName = (value) => String(value).trim().toLocaleLowerCase("fr");
const editablePost = (post) => ({ ...post, paidBy: isDirectionBudgetPost(post) ? "direction" : "office", amount: String(post.amountCents / 100) });
const initialPost = (label = "", paidBy = "direction") => ({ id: crypto.randomUUID(), label, amount: "", paidBy });
const costSuggestion = (line, projection) => Math.max(projection.people > 0 ? line.totalCents : line.plannedCents, 0);
const amountCents = (input) => Math.round((Number(String(input).replace(",", ".")) || 0) * 100);

function importProduction(draft, projection) {
  const rows = [...draft];
  const names = new Set(rows.map((post) => postName(post.label)));
  for (const line of projection?.model?.lines || []) {
    if (rows.some((post) => post.productionKey === line.key)) continue;
    const base = line.label.trim().slice(0, 72) || "Dépense";
    const index = rows.findIndex((post) => !post.productionKey && postName(post.label) === postName(base));
    if (index >= 0) {
      rows[index] = { ...rows[index], productionKey: line.key };
      continue;
    }
    let label = base;
    let suffix = 2;
    while (names.has(postName(label))) label = base + " (" + suffix++ + ")";
    names.add(postName(label));
    rows.push({ ...initialPost(label, "office"), amount: String(costSuggestion(line, projection) / 100), productionKey: line.key });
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
  const usedPosts = useMemo(() => new Set(expenses.map((expense) => expense.postId)), [expenses]);
  const forecast = new Map((projection?.model?.lines || []).map((line) => [line.key, line]));
  const grant = draft.filter(isDirectionBudgetPost).reduce((sum, post) => sum + amountCents(post.amount), 0);
  const headOffice = draft.filter((post) => !isDirectionBudgetPost(post)).reduce((sum, post) => sum + amountCents(post.amount), 0);
  const updatePost = (id, patch) => setDraft((previous) => previous.map((post) => post.id === id ? { ...post, ...patch } : post));

  const save = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: "" });
    try {
      await updateSessionResource(url, { action: "budget", revision, assignmentId, posts: draft });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  return (
    <Card>
      <h2 className="text-lg font-bold text-[#24173D]">Répartition du budget</h2>
      <p className="mt-1 mb-4 text-sm text-[#6b5c7b]">Choisissez qui règle chaque dépense et ajustez les montants à accorder.</p>
      <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={state.busy} className="space-y-3">
          {directors.length ? (
            <label className="block max-w-sm">
              <span className={labelClass}>Direction référente</span>
              <select value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)} className={inputClass}>
                <option value="">Choisir parmi les affectations RH</option>
                {directors.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.role}</option>)}
              </select>
            </label>
          ) : <p className="text-sm text-[#6b5c7b]">Le budget peut être préparé avant l’affectation de la direction dans RH.</p>}
          {draft.map((post) => {
            const line = forecast.get(post.productionKey);
            const used = usedPosts.has(post.id);
            return (
              <div key={post.id} className="grid items-start gap-3 rounded-xl border border-[#ece3f3] p-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <label>
                  <span className={labelClass}>Dépense</span>
                  <input value={post.label} onChange={(event) => updatePost(post.id, { label: event.target.value })} maxLength={80} required className={inputClass} />
                  {line && <span className="mt-1 block text-xs text-[#6b5c7b]">{projection.people > 0 ? line.formula : line.plannedFormula}</span>}
                </label>
                <label>
                  <span className={labelClass}>Réglé par</span>
                  <select value={post.paidBy} disabled={used} onChange={(event) => updatePost(post.id, { paidBy: event.target.value })} className={inputClass}>
                    <option value="office">Siège</option>
                    <option value="direction">Direction</option>
                  </select>
                </label>
                <div>
                  <label>
                    <span className={labelClass}>{post.paidBy === "office" ? "Montant siège (€)" : "Montant accordé (€)"}</span>
                    <input value={post.amount} onChange={(event) => updatePost(post.id, { amount: event.target.value })} inputMode="decimal" maxLength={9} required className={inputClass} />
                  </label>
                  {line && (
                    <button type="button" className="mt-1 text-xs font-bold text-[#9c2a59] underline" onClick={() => updatePost(post.id, { amount: String(costSuggestion(line, projection) / 100) })}>
                      Reprendre {formatBudgetAmount(costSuggestion(line, projection))}
                    </button>
                  )}
                </div>
                {!used && <button type="button" className={buttonSecondary + " mt-0 lg:mt-6"} aria-label={"Retirer " + (post.label || "ce poste")} onClick={() => setDraft((items) => items.filter((item) => item.id !== post.id))}>Retirer</button>}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            {draft.length < MAX_SESSION_BUDGET_POSTS && <button type="button" className={buttonSecondary} onClick={() => setDraft((items) => [...items, initialPost()])}>Ajouter un poste</button>}
            {projection?.model && <button type="button" className={buttonSecondary} onClick={() => setDraft((items) => importProduction(items, projection))}>Importer les dépenses de Production</button>}
            {!draft.length && !projection?.model && <button type="button" className={buttonSecondary} onClick={() => setDraft(SUGGESTED_BUDGET_POSTS.map((label) => initialPost(label)))}>Proposer les postes habituels</button>}
          </div>
          {projection?.model && projection.people === 0 && <p className="text-sm text-[#6b5c7b]">En attendant les inscriptions et les affectations, les montants proposés reprennent l’effectif prévu en Production.</p>}
        </fieldset>
        <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-xl bg-[#f7eff6] p-3 text-sm text-[#24173D]">
          <p>Enveloppe direction <strong>{formatBudgetAmount(grant)}</strong></p>
          <p>À régler par le siège <strong>{formatBudgetAmount(headOffice)}</strong></p>
        </div>
        <SessionProblem error={state.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Valider la répartition"}</button>
          <button type="button" disabled={state.busy} onClick={onCancel} className={buttonSecondary}>Annuler</button>
        </div>
      </form>
    </Card>
  );
}
