
"use client";

import { useMemo, useRef, useState } from "react";
import { Badge, buttonPrimary, buttonSecondary, Card, EmptyState, inputClass, labelClass, Loader, SectionTitle } from "@/src/components/espace/ui";
import { budgetSummary, EXPENSE_STATUS, formatBudgetAmount, isDirectionBudgetPost } from "@/src/lib/sessionOperations";
import BudgetAllocationEditor from "./BudgetAllocationEditor";
import BudgetProjection from "./BudgetProjection";
import { fetchSessionResource, updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { PrivateDownload, ReviewActions, SessionFileInput, SessionProblem, shortDate, useSessionResource, validateSessionFile } from "./SessionOperationsUi";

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

export default function SessionBudget({ url, initialEdit = false, prepareFor = "" }) {
  const { data, error, refresh } = useSessionResource(url, url.endsWith("espace=bureau") ? 60000 : 0);
  const [form, setForm] = useState(initialEdit ? "budget" : "");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const directionPosts = useMemo(() => data?.posts.filter(isDirectionBudgetPost) || [], [data]);
  const summary = useMemo(() => data ? budgetSummary(directionPosts, data.expenses) : null, [directionPosts, data]);
  const finish = (text) => {
    setForm("");
    setNotice(text);
    refresh();
  };
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du budget…" />;

  const canEdit = data.canManage && !form;
  const canAdd = data.canSpend && directionPosts.length > 0 && !form;
  const expenses = data.expenses.filter((item) => !filter || item.postId === filter);
  const { total, lines } = summary;
  const officePosts = data.posts.filter((post) => !isDirectionBudgetPost(post));
  const assigned = data.directors?.find((person) => person.id === data.assignmentId);
  return (
    <div className="space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">{notice}</p>}
      {data.projection && <BudgetProjection projection={data.projection} />}
      <SectionTitle action={canEdit && <button type="button" className={buttonPrimary} onClick={() => setForm("budget")}>Répartir le budget</button>}>Budget confié à la direction</SectionTitle>
      {assigned && <p className="text-sm text-[#6b5c7b]">Direction référente · {assigned.name}</p>}
      {form === "budget" && data.canManage && <BudgetAllocationEditor url={url} data={data} prepareFor={prepareFor} onSave={() => finish("Répartition enregistrée.")} onCancel={() => setForm("")} />}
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
      {lines.length > 0 && <h3 className="font-bold">Enveloppes par poste</h3>}
      {!lines.length ? <EmptyState title="Aucun poste confié à la direction">Les postes apparaîtront quand le bureau aura validé la répartition.</EmptyState> : (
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
      {officePosts.length > 0 && (
        <Card>
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-bold">À régler par le siège</h3>
            <strong>{formatBudgetAmount(officePosts.reduce((sum, post) => sum + post.amountCents, 0))}</strong>
          </div>
          <ul className="mt-2 divide-y divide-[#ece3f3]">
            {officePosts.map((post) => <li key={post.id} className="flex justify-between gap-2 py-2 text-sm"><span>{post.label}</span><span>{formatBudgetAmount(post.amountCents)}</span></li>)}
          </ul>
        </Card>
      )}
      <SectionTitle action={canAdd && <button type="button" className={buttonPrimary} onClick={() => setForm("expense")}>Ajouter une dépense</button>}>Dépenses</SectionTitle>
      {form === "expense" && <ExpenseForm url={url} posts={directionPosts} onSave={() => finish("Dépense et justificatif enregistrés.")} onCancel={() => setForm("")} />}
      {data.expenses.length > 0 && (
        <label className="block max-w-xs">
          <span className={labelClass}>Filtrer par poste</span>
          <select className={inputClass} value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">Tous les postes</option>
            {directionPosts.map((post) => <option key={post.id} value={post.id}>{post.label}</option>)}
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
