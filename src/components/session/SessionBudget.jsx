"use client";

import { Fragment, useState } from "react";
import { FaAngleDown, FaBuilding, FaPlus, FaUsers, FaWallet } from "react-icons/fa";
import { Badge, buttonPrimary, buttonSecondary, Card, inputClass, labelClass, Loader } from "@/src/components/espace/ui";
import { budgetPostPayer, budgetSummary, EXPENSE_STATUS, formatBudgetAmount } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import BudgetAllocationEditor from "./BudgetAllocationEditor";
import BudgetExpenseEntry from "./BudgetExpenseEntry";
import BudgetProjection from "./BudgetProjection";
import { PrivateDownload, ReviewActions, SessionProblem, shortDate, useSessionResource } from "./SessionOperationsUi";

const payers = { office: "Siège", direction: "Direction" };
const money = "whitespace-nowrap tabular-nums";
const cell = "px-0 py-0 lg:px-4 lg:py-3";
const heading = "px-4 py-2.5 font-semibold";
const tableClass = "block w-full text-left text-sm lg:table";
const tableHead = "hidden bg-[#f8f4fa] text-[#584369] lg:table-header-group";
const tableBody = "block divide-y divide-[#eee6f3] lg:table-row-group";
const option = "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-[#942957] hover:bg-[#f8edf4]";

function PayerBadge({ payer }) {
  return <Badge tone={payer === "office" ? "info" : "pink"}>{payers[payer]}</Badge>;
}

function PayerTotal({ payer, total }) {
  const isOffice = payer === "office";
  const Icon = isOffice ? FaBuilding : FaUsers;
  return (
    <Card className={"min-w-0 border-t-[3px] " + (isOffice ? "border-t-[#644890]" : "border-t-[#B8336A]")}>
      <h3 className="flex items-center gap-2 font-bold"><Icon aria-hidden="true" className={isOffice ? "text-[#644890]" : "text-[#9c2a59]"} />{payers[payer]}</h3>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        {[
          ["Enveloppe", total.amountCents],
          ["Enregistré", total.spentCents],
          ["Disponible", total.availableCents],
        ].map(([label, amount]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-medium text-[#6b5c7b]">{label}</dt>
            <dd className={"mt-0.5 break-words font-bold tabular-nums sm:text-base xl:text-lg " + (amount < 0 ? "text-red-700" : "")}>{formatBudgetAmount(amount)}</dd>
          </div>
        ))}
      </dl>
      {total.pendingCents > 0 && <p className="mt-2 text-xs font-semibold text-[#855609]">{formatBudgetAmount(total.pendingCents)} à vérifier</p>}
    </Card>
  );
}

function BudgetPosts({ lines, canAdd, payer, onAdd, onFocus }) {
  return (
    <Card className="!p-0">
      <h3 className="px-4 py-3 text-base font-bold sm:px-5">Postes du budget</h3>
      {!lines.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun poste réparti pour cette session.</p> : (
        <table className={tableClass} aria-label="Postes du budget">
          <thead className={tableHead}><tr>
            <th scope="col" className={heading}>Poste</th>
            <th scope="col" className={heading}>Réglé par</th>
            <th scope="col" className={heading + " text-right"}>Enveloppe</th>
            <th scope="col" className={heading + " text-right"}>Enregistré</th>
            <th scope="col" className={heading + " text-right"}>Disponible</th>
            <th scope="col" className="sr-only lg:not-sr-only"><span className="sr-only">Saisie</span></th>
          </tr></thead>
          <tbody className={tableBody}>
            {lines.map((post) => {
              const owner = budgetPostPayer(post);
              return (
                <tr key={post.id} className="grid grid-cols-3 items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-[#fdf9fc] lg:table-row">
                  <th scope="row" className={cell + " col-span-2 min-w-0 text-left"}>
                    <button type="button" onClick={() => onFocus(post.id)} className="break-words text-left font-bold hover:text-[#9c2a59] hover:underline">{post.label}</button>
                  </th>
                  <td className={cell + " text-right lg:text-left"}><PayerBadge payer={owner} /></td>
                  {[
                    ["Enveloppe", post.amountCents],
                    ["Enregistré", post.spentCents],
                    ["Disponible", post.availableCents],
                  ].map(([label, amount]) => (
                    <td key={label} className={cell + " min-w-0 lg:text-right"}>
                      <span className="block text-xs text-[#6b5c7b] lg:hidden">{label}</span>
                      <span className={"break-words tabular-nums lg:whitespace-nowrap " + (label === "Disponible" ? "font-bold " : "") + (amount < 0 ? "text-red-700" : "")}>{formatBudgetAmount(amount)}</span>
                    </td>
                  ))}
                  <td className="col-span-3 lg:px-3 lg:py-1 lg:text-right">
                    {canAdd && owner === payer && (
                      <button type="button" aria-label={"Ajouter une dépense sur " + post.label} onClick={() => onAdd(post.id)} className={option}>
                        <FaPlus aria-hidden="true" className="size-3" /> Ajouter
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function ExpenseDetails({ expense, payer, canManage, url, onChange }) {
  const review = canManage && expense.status === "submitted";
  const cancel = canManage && payer === "office" && expense.status === "validated";
  return (
    <div className="flex flex-wrap items-start gap-3">
      {expense.fileName && <PrivateDownload url={url + "&justificatif=" + expense.id} fileName={expense.fileName}>Justificatif</PrivateDownload>}
      {expense.reviewNote && <p className="w-full text-sm text-[#6b5c7b]">{expense.reviewNote}</p>}
      {review && <ReviewActions id={"decider-" + expense.id} rejectLabel="Demander une correction" onReview={async (accepted, note) => {
        await updateSessionResource(url, { action: "review", id: expense.id, status: accepted ? "validated" : "rejected", note });
        onChange(accepted ? "Dépense validée." : "Correction demandée.");
      }} />}
      {cancel && <ReviewActions id={"annuler-" + expense.id} canAccept={false} rejectLabel="Annuler la dépense" onReview={async (_, note) => {
        await updateSessionResource(url, { action: "cancelExpense", id: expense.id, note });
        onChange("Dépense annulée.");
      }} />}
    </div>
  );
}

function ExpenseJournal({ url, data, filter, setFilter, onChange }) {
  const [pending, setPending] = useState(false);
  const [opened, setOpened] = useState("");
  const posts = new Map(data.posts.map((post) => [post.id, post]));
  const relevant = data.expenses.filter((item) => (!filter || item.postId === filter) && (!pending || item.status === "submitted"));

  return (
    <Card className="!p-0" as="section">
      <div id="budget-expense-journal" className="flex scroll-mt-28 flex-wrap items-end justify-between gap-3 px-4 py-3 sm:px-5">
        <h3 className="text-base font-bold">Journal des dépenses</h3>
        <div className="flex flex-wrap items-end gap-3">
          {data.posts.length > 0 && (
            <label>
              <span className={labelClass + " sr-only"}>Filtrer par poste</span>
              <select value={filter} onChange={(event) => setFilter(event.target.value)} className={inputClass + " max-w-60 !py-1.5 !text-sm"}>
                <option value="">Tous les postes</option>
                {data.posts.map((post) => <option key={post.id} value={post.id}>{post.label}{data.scope === "office" ? " · " + payers[budgetPostPayer(post)] : ""}</option>)}
              </select>
            </label>
          )}
          {data.canManage && (
            <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-semibold text-[#6b5c7b]">
              <input type="checkbox" className="accent-[#B8336A]" checked={pending} onChange={(event) => setPending(event.target.checked)} /> À vérifier
            </label>
          )}
        </div>
      </div>
      {!relevant.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucune dépense enregistrée{filter || pending ? " pour ce filtre." : "."}</p> : (
        <table className={tableClass} aria-label="Journal des dépenses">
          <thead className={tableHead}><tr>
            <th scope="col" className={heading}>Date</th>
            <th scope="col" className={heading}>Dépense</th>
            <th scope="col" className={heading}>Réglé par</th>
            <th scope="col" className={heading + " text-right"}>Montant</th>
            <th scope="col" className={heading}>Statut</th>
            <th scope="col" className="sr-only lg:not-sr-only"><span className="sr-only">Détails</span></th>
          </tr></thead>
          <tbody className={tableBody}>
            {relevant.map((expense) => {
              const post = posts.get(expense.postId);
              const payer = budgetPostPayer(post || {});
              const status = EXPENSE_STATUS[expense.status];
              const open = opened === expense.id;
              const hasDetails = expense.fileName || expense.reviewNote ||
                data.canManage && (expense.status === "submitted" || payer === "office" && expense.status === "validated");
              return (
                <Fragment key={expense.id}>
                  <tr className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 hover:bg-[#fdf9fc] lg:table-row">
                    <td className={cell + " whitespace-nowrap text-xs text-[#6b5c7b] sm:text-sm"}>{shortDate(expense.date)}</td>
                    <th scope="row" className={cell + " col-span-2 row-start-2 min-w-0 text-left lg:max-w-80"}>
                      <span className="block break-words font-bold">{expense.label}</span>
                      <span className="block break-words text-xs font-normal text-[#6b5c7b]">{[post?.label !== expense.label && post?.label, expense.author].filter(Boolean).join(" · ")}</span>
                    </th>
                    <td className={cell + " text-right lg:text-left"}><PayerBadge payer={payer} /></td>
                    <td className={cell + " col-start-2 row-start-3 text-right font-bold " + money}>{formatBudgetAmount(expense.amountCents)}</td>
                    <td className={cell + " col-start-1 row-start-3"}>{status && <Badge tone={status.tone}>{status.label}</Badge>}</td>
                    <td className="col-span-2 lg:px-3 lg:py-1 lg:text-right">
                      {hasDetails && <button type="button" className={option} aria-expanded={open} aria-controls={"detail-" + expense.id} aria-label={"Détails de " + expense.label} onClick={() => setOpened(open ? "" : expense.id)}>
                        Détails <FaAngleDown aria-hidden="true" className={open ? "rotate-180" : ""} />
                      </button>}
                    </td>
                  </tr>
                  {open && <tr id={"detail-" + expense.id} className="block bg-[#fbf6fb] lg:table-row"><td colSpan={6} className="block px-4 py-3 lg:table-cell">
                    <ExpenseDetails expense={expense} payer={payer} canManage={data.canManage} url={url} onChange={(text) => { setOpened(""); onChange(text); }} />
                  </td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function SessionBudget({ url, initialEdit = false, prepareFor = "" }) {
  const { data, error, refresh } = useSessionResource(url, 60000);
  const [form, setForm] = useState(initialEdit ? { type: "budget" } : null);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const refreshWith = (text) => {
    setNotice(text);
    refresh();
  };
  const finish = (text) => {
    setForm(null);
    refreshWith(text);
  };
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du budget…" />;

  const payer = data.scope === "office" ? "office" : "direction";
  const office = payer === "office";
  const scopes = office ? ["office", "direction"] : ["direction"];
  const summaries = scopes.map((key) => ({
    payer: key, ...budgetSummary(data.posts.filter((post) => budgetPostPayer(post) === key), data.expenses),
  }));
  const ownPosts = data.posts.filter((post) => budgetPostPayer(post) === payer);
  const canAdd = data.canSpend && (office || ownPosts.length > 0);
  const assigned = data.directors?.find((person) => person.id === data.assignmentId);
  const suggested = [...new Set((data.projection?.model?.lines || []).map((line) => line.label.trim().slice(0, 80)).filter(Boolean))];

  function openForm(type, postId = "") {
    setNotice("");
    setForm({ type, postId });
  }

  function focusPost(id) {
    setFilter(id);
    document.getElementById("budget-expense-journal")?.scrollIntoView({ block: "nearest" });
  }

  const addExpense = canAdd && !form && (
    <button type="button" className={buttonPrimary + (office ? "" : " w-full sm:w-auto")} onClick={() => openForm("expense")}>
      <FaPlus aria-hidden="true" className="size-3" /> Ajouter une dépense
    </button>
  );

  return (
    <div className="min-w-0 space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      {office ? (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#301c46] px-4 py-4 text-white sm:px-5">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold"><FaWallet aria-hidden="true" className="size-4 text-[#efbfd7]" />Budget du séjour</h2>
            {assigned && <p className="mt-1 text-sm text-[#e9daee]">Direction référente · {assigned.name}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {data.canManage && !form && <button type="button" className={buttonSecondary} onClick={() => openForm("budget")}>Répartir le budget</button>}
            {addExpense}
          </div>
        </header>
      ) : addExpense && <div className="flex justify-end">{addExpense}</div>}
      {notice && <p role="status" className="rounded-xl bg-green-50 px-4 py-2.5 text-sm font-semibold text-green-800">{notice}</p>}
      {form?.type === "expense" && canAdd && (
        <BudgetExpenseEntry key={form.postId} url={url} posts={ownPosts} initialPost={form.postId} office={office} suggested={suggested}
          onCancel={() => setForm(null)} onSave={() => { setFilter(""); finish("Dépense enregistrée."); }} />
      )}
      {form?.type === "budget" && data.canManage && (
        <BudgetAllocationEditor url={url} data={data} prepareFor={prepareFor} onSave={() => finish("Répartition enregistrée.")} onCancel={() => setForm(null)} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {summaries.map((group) => <PayerTotal key={group.payer} payer={group.payer} total={group.total} />)}
      </div>
      <BudgetPosts lines={summaries.flatMap((group) => group.lines)} payer={payer} canAdd={canAdd && !form} onAdd={(id) => openForm("expense", id)} onFocus={focusPost} />
      <ExpenseJournal url={url} data={data} filter={filter} setFilter={setFilter} onChange={refreshWith} />
      {data.projection && (
        <details className="group rounded-2xl border border-[#ece3f3] bg-white">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-bold [&::-webkit-details-marker]:hidden">
            Prévisionnel selon l’effectif <FaAngleDown aria-hidden="true" className="group-open:rotate-180" />
          </summary>
          <div className="px-2 pb-2 sm:px-3 sm:pb-3"><BudgetProjection projection={data.projection} /></div>
        </details>
      )}
    </div>
  );
}
