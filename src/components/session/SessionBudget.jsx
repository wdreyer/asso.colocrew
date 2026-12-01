
"use client";

import { useMemo, useRef, useState } from "react";
import { Badge, buttonPrimary, buttonSecondary, Card, EmptyState, inputClass, labelClass, Loader, SectionTitle } from "@/src/components/espace/ui";
import { budgetSummary, EXPENSE_STATUS, formatBudgetAmount, SUGGESTED_BUDGET_POSTS } from "@/src/lib/sessionOperations";
import { fetchSessionResource, updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { PrivateDownload, ReviewActions, SessionFileInput, SessionProblem, shortDate, useSessionResource, validateSessionFile } from "./SessionOperationsUi";

function initialPost(label = "") {
  return { id: crypto.randomUUID(), label, amount: "" };
}

function BudgetEditor({ url, posts, revision, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => posts.map((post) => ({ ...post, amount: String(post.amountCents / 100) })));
  const [state, setState] = useState({ busy: false, error: "" });
  const updatePost = (id, patch) => setDraft((previous) => previous.map((post) => post.id === id ? { ...post, ...patch } : post));
  const save = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: "" });
    try {
      await updateSessionResource(url, { action: "budget", revision, posts: draft });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <Card>
      <h2 className="mb-4 text-lg font-bold text-[#24173D]">Enveloppes par poste</h2>
      <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={state.busy} className="space-y-3">
          {draft.map((post) => (
            <div key={post.id} className="grid items-end gap-2 rounded-xl border border-[#ece3f3] p-3 sm:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_auto] sm:border-0 sm:p-0">
              <label>
                <span className={labelClass}>Libellé du poste</span>
                <input value={post.label} onChange={(event) => updatePost(post.id, { label: event.target.value })} maxLength={80} required className={inputClass} />
              </label>
              <label>
                <span className={labelClass}>Enveloppe (€)</span>
                <input value={post.amount} onChange={(event) => updatePost(post.id, { amount: event.target.value })} inputMode="decimal" maxLength={9} required className={inputClass} />
              </label>
              <button type="button" className={buttonSecondary} aria-label={"Retirer " + (post.label || "ce poste")} onClick={() => setDraft((items) => items.filter((item) => item.id !== post.id))}>Retirer</button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {draft.length < 30 && <button type="button" className={buttonSecondary} onClick={() => setDraft((items) => [...items, initialPost()])}>Ajouter un poste</button>}
            {!draft.length && <button type="button" className={buttonSecondary} onClick={() => setDraft(SUGGESTED_BUDGET_POSTS.map(initialPost))}>Proposer les postes habituels</button>}
          </div>
        </fieldset>
        <SessionProblem error={state.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Enregistrer les enveloppes"}</button>
          <button type="button" disabled={state.busy} onClick={onCancel} className={buttonSecondary}>Annuler</button>
        </div>
      </form>
    </Card>
  );
}

function ExpenseForm({ url, posts, onSave, onCancel }) {
  const operationId = useRef("");
  const [state, setState] = useState({ busy: false, error: "" });
  const save = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setState({ busy: true, error: "" });
    try {
      validateSessionFile(data.get("file"));
      operationId.current ||= crypto.randomUUID();
      data.set("id", operationId.current);
      await fetchSessionResource(url, { method: "POST", body: data });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <Card>
      <h2 className="mb-4 text-lg font-bold text-[#24173D]">Nouvelle dépense</h2>
      <form className="space-y-4" onSubmit={save} onChange={() => { operationId.current = ""; }}>
        <fieldset disabled={state.busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label>
            <span className={labelClass}>Poste</span>
            <select name="postId" className={inputClass} required defaultValue={posts.length === 1 ? posts[0].id : ""}>
              <option value="" disabled>Choisir un poste</option>
              {posts.map((post) => <option key={post.id} value={post.id}>{post.label}</option>)}
            </select>
          </label>
          <label>
            <span className={labelClass}>Libellé de la dépense</span>
            <input name="label" required maxLength={140} className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>Montant (€)</span>
            <input name="amount" required inputMode="decimal" maxLength={9} className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>Date</span>
            <input name="date" type="date" required defaultValue={new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })} className={inputClass} />
          </label>
          <div className="min-w-0 sm:col-span-2"><SessionFileInput id="budget-expense-file" label="Justificatif de la dépense" /></div>
        </fieldset>
        <SessionProblem error={state.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Dépôt en cours…" : "Enregistrer la dépense"}</button>
          <button type="button" disabled={state.busy} onClick={onCancel} className={buttonSecondary}>Annuler</button>
        </div>
      </form>
    </Card>
  );
}

export default function SessionBudget({ url }) {
  const { data, error, refresh } = useSessionResource(url);
  const [form, setForm] = useState("");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const summary = useMemo(() => data ? budgetSummary(data.posts, data.expenses) : null, [data]);
  const finish = (text) => {
    setForm("");
    setNotice(text);
    refresh();
  };
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du budget…" />;

  const canEdit = data.canManage && !form;
  const canAdd = data.canSpend && data.posts.length > 0 && !form;
  const expenses = data.expenses.filter((item) => !filter || item.postId === filter);
  const { total, lines } = summary;
  return (
    <div className="space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">{notice}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Budget accordé", total.amountCents],
          ["Dépenses enregistrées", total.spentCents],
          ["Disponible", total.availableCents],
        ].map(([label, amount]) => (
          <Card key={label}>
            <p className="text-sm font-semibold text-[#6b5c7b]">{label}</p>
            <p className={"mt-1 text-2xl font-bold tabular-nums " + (amount < 0 ? "text-red-700" : "")}>{formatBudgetAmount(amount)}</p>
          </Card>
        ))}
      </div>
      <SectionTitle action={canEdit && <button type="button" className={buttonPrimary} onClick={() => setForm("budget")}>Modifier les enveloppes</button>}>Budget par poste</SectionTitle>
      {form === "budget" && <BudgetEditor url={url} posts={data.posts} revision={data.revision} onSave={() => finish("Enveloppes enregistrées.")} onCancel={() => setForm("")} />}
      {!lines.length ? <EmptyState title="Aucun poste budgétaire">Les postes apparaîtront dès que le bureau aura défini les enveloppes.</EmptyState> : (
        <Card>
          <div className="divide-y divide-[#ece3f3] sm:hidden">
            {lines.map((post) => (
              <div key={post.id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-bold">{post.label}</p>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-[#6b5c7b]">Accordé</dt><dd>{formatBudgetAmount(post.amountCents)}</dd></div>
                  <div><dt className="text-[#6b5c7b]">Dépensé</dt><dd>{formatBudgetAmount(post.spentCents)}</dd></div>
                  <div><dt className="text-[#6b5c7b]">Disponible</dt><dd className={"font-bold " + (post.availableCents < 0 ? "text-red-700" : "")}>{formatBudgetAmount(post.availableCents)}</dd></div>
                </dl>
              </div>
            ))}
          </div>
          <table className="hidden w-full text-left text-sm sm:table">
            <thead className="text-[#6b5c7b]"><tr>
              <th scope="col" className="px-2 pb-3">Poste</th>
              <th scope="col" className="px-2 pb-3 text-right">Accordé</th>
              <th scope="col" className="px-2 pb-3 text-right">Dépensé</th>
              <th scope="col" className="px-2 pb-3 text-right">Disponible</th>
            </tr></thead>
            <tbody>{lines.map((post) => (
              <tr key={post.id} className="border-t border-[#ece3f3]">
                <th scope="row" className="px-2 py-3 font-semibold">{post.label}</th>
                <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{formatBudgetAmount(post.amountCents)}</td>
                <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{formatBudgetAmount(post.spentCents)}</td>
                <td className={"whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums " + (post.availableCents < 0 ? "text-red-700" : "")}>{formatBudgetAmount(post.availableCents)}</td>
              </tr>
            ))}</tbody>
          </table>
          {total.pendingCents > 0 && <p className="mt-3 px-2 text-sm text-[#6b5c7b]">Dont {formatBudgetAmount(total.pendingCents)} de dépenses à vérifier.</p>}
        </Card>
      )}
      <SectionTitle action={canAdd && <button type="button" className={buttonPrimary} onClick={() => setForm("expense")}>Ajouter une dépense</button>}>Dépenses</SectionTitle>
      {form === "expense" && <ExpenseForm url={url} posts={data.posts} onSave={() => finish("Dépense et justificatif enregistrés.")} onCancel={() => setForm("")} />}
      {data.expenses.length > 0 && (
        <label className="block max-w-xs">
          <span className={labelClass}>Filtrer par poste</span>
          <select className={inputClass} value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">Tous les postes</option>
            {data.posts.map((post) => <option key={post.id} value={post.id}>{post.label}</option>)}
          </select>
        </label>
      )}
      {!expenses.length ? <EmptyState title="Aucune dépense enregistrée" /> : expenses.map((item) => {
        const status = EXPENSE_STATUS[item.status];
        const post = data.posts.find((entry) => entry.id === item.postId);
        return (
          <Card key={item.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-bold">{item.label} · {formatBudgetAmount(item.amountCents)}</p>
                <p className="mt-1 text-sm text-[#6b5c7b]">{[post?.label, shortDate(item.date), item.author].filter(Boolean).join(" · ")}</p>
              </div>
              {status && <Badge tone={status.tone}>{status.label}</Badge>}
            </div>
            {item.reviewNote && <p className="mt-2 text-sm text-red-700">{item.reviewNote}</p>}
            <div className="mt-3 flex flex-wrap items-start gap-2">
              <PrivateDownload url={url + "&justificatif=" + item.id} fileName={item.fileName}>Télécharger le justificatif</PrivateDownload>
              {data.canManage && item.status === "submitted" && (
                <ReviewActions id={"depense-" + item.id} rejectLabel="Demander une correction" onReview={async (accepted, note) => {
                  await updateSessionResource(url, { action: "review", id: item.id, status: accepted ? "validated" : "rejected", note });
                  finish(accepted ? "Dépense validée." : "Correction demandée.");
                }} />
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
