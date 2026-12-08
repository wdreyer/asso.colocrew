"use client";

import { useMemo, useState } from "react";
import { FaAngleDown, FaBuilding, FaCheck, FaPaperclip, FaPlus, FaUsers, FaWallet } from "react-icons/fa";
import { Badge, buttonSecondary, Card, inputClass, Loader } from "@/src/components/espace/ui";
import { budgetPostPayer, budgetSummary, EXPENSE_STATUS, formatBudgetAmount } from "@/src/lib/sessionOperations";
import { downloadSessionResource, updateSessionResource } from "@/src/lib/sessionOperationsClient";
import BudgetAllocationEditor from "./BudgetAllocationEditor";
import BudgetExpenseEntry from "./BudgetExpenseEntry";
import BudgetProjection from "./BudgetProjection";
import { ReviewActions, SessionProblem, shortDate, useSessionResource } from "./SessionOperationsUi";

const PAYERS = {
  office: { label: "Siège", Icon: FaBuilding, tone: "info", bar: "bg-[#644890]", border: "border-t-[#644890]", text: "text-[#644890]" },
  direction: { label: "Direction", Icon: FaUsers, tone: "pink", bar: "bg-[#B8336A]", border: "border-t-[#B8336A]", text: "text-[#9c2a59]" },
};
const COUNTED = (expense) => !["rejected", "cancelled"].includes(expense.status);
const money = "whitespace-nowrap tabular-nums";
const smallButton = "inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-[#942957] hover:bg-[#f8edf4] disabled:opacity-50";
const select = inputClass + " !w-auto max-w-56 !py-1.5 !text-sm";

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function PayerBadge({ payer }) {
  return <Badge tone={PAYERS[payer].tone}>{PAYERS[payer].label}</Badge>;
}

/** Barre dépensé / enveloppe : la part « à vérifier » en ambre, le dépassement en rouge. */
function Meter({ total, bar = "bg-[#B8336A]", thin = false }) {
  const scale = Math.max(total.amountCents, total.spentCents, 1);
  const checked = total.spentCents - total.pendingCents;
  const over = total.spentCents > total.amountCents;
  return (
    <div aria-hidden="true" className={"flex w-full overflow-hidden rounded-full bg-[#eee6f3] " + (thin ? "h-1.5" : "h-2.5")}>
      <span className={over ? "bg-red-600" : bar} style={{ width: (checked / scale) * 100 + "%" }} />
      <span className="bg-[#f0b23e]" style={{ width: (total.pendingCents / scale) * 100 + "%" }} />
    </div>
  );
}

function EnvelopeCard({ title, payer, total }) {
  const theme = PAYERS[payer] || { Icon: FaWallet, border: "border-t-[#24173D]", bar: "bg-[#24173D]", text: "text-[#24173D]" };
  const over = total.availableCents < 0;
  return (
    <Card className={"min-w-0 border-t-[3px] " + theme.border}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-[#584369]"><theme.Icon aria-hidden="true" className={theme.text} />{title}</h3>
      <p className="mt-3 text-xs font-semibold text-[#6b5c7b]">{over ? "Dépassement" : "Reste"}</p>
      <p className={"text-2xl font-bold tabular-nums xl:text-3xl " + (over ? "text-red-700" : "text-[#24173D]")}>{formatBudgetAmount(over ? -total.availableCents : total.availableCents)}</p>
      <div className="mt-3"><Meter total={total} bar={theme.bar} /></div>
      <p className="mt-2 text-sm text-[#514361]">
        Dépensé <strong className={money}>{formatBudgetAmount(total.spentCents)}</strong> sur <span className={money}>{formatBudgetAmount(total.amountCents)}</span>
        {total.amountCents > 0 && <span className="text-[#6b5c7b]"> · {percent(total.spentCents, total.amountCents)} %</span>}
      </p>
      {total.pendingCents > 0 && <p className="mt-1 text-xs font-semibold text-[#855609]">dont {formatBudgetAmount(total.pendingCents)} à vérifier</p>}
    </Card>
  );
}

function Spenders({ spenders, totalCents, office, active, onPick }) {
  return (
    <Card className="min-w-0">
      <h3 className="flex items-center gap-2 text-sm font-bold text-[#584369]"><FaUsers aria-hidden="true" className="text-[#9c2a59]" />Qui a dépensé</h3>
      {!spenders.length ? <p className="mt-3 text-sm text-[#6b5c7b]">Aucune dépense pour l’instant.</p> : (
        <ul className="mt-2 space-y-1">
          {spenders.map((person) => (
            <li key={person.name}>
              <button type="button" aria-pressed={active === person.name} onClick={() => onPick(active === person.name ? "" : person.name)}
                className={"block w-full rounded-lg px-2 py-1.5 text-left hover:bg-[#f8f1f6] " + (active === person.name ? "bg-[#f8edf4] ring-1 ring-[#e7c3d6]" : "")}>
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-bold text-[#24173D]">{person.name}</span>
                  <strong className={money}>{formatBudgetAmount(person.cents)}</strong>
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <span className="h-1.5 grow overflow-hidden rounded-full bg-[#eee6f3]"><span className="block h-full bg-[#9c2a59]" style={{ width: percent(person.cents, totalCents) + "%" }} /></span>
                  <span className="whitespace-nowrap text-xs text-[#6b5c7b]">
                    {person.count} {person.count > 1 ? "dépenses" : "dépense"}{office && " · " + [...person.payers].map((key) => PAYERS[key].label).join(" + ")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BudgetPosts({ lines, office, canAdd, onAdd, onFocus }) {
  return (
    <Card className="!p-0">
      <h3 className="px-4 py-3 text-base font-bold sm:px-5">Postes du budget</h3>
      {!lines.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun poste réparti pour cette session.</p> : (
        <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
          <li aria-hidden="true" className="hidden bg-[#f8f4fa] px-5 py-2 text-xs font-semibold text-[#6b5c7b] lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(8rem,1fr)_repeat(3,7rem)_auto] lg:gap-x-4">
            <span /><span /><span className="text-right">Enveloppe</span><span className="text-right">Dépensé</span><span className="text-right">Reste</span><span className="w-[5.5rem]" />
          </li>
          {lines.map((post) => {
            const over = post.availableCents < 0;
            return (
              <li key={post.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-2.5 hover:bg-[#fdf9fc] sm:px-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(8rem,1fr)_repeat(3,7rem)_auto]">
                <div className="flex min-w-0 items-center gap-2">
                  <button type="button" onClick={() => onFocus(post.id)} title="Voir les dépenses de ce poste"
                    className="min-w-0 truncate text-left text-sm font-bold hover:text-[#9c2a59] hover:underline">{post.label}</button>
                  {office && <PayerBadge payer={budgetPostPayer(post)} />}
                </div>
                <div className="col-span-2 row-start-2 lg:col-span-1 lg:row-start-auto"><Meter total={post} bar={PAYERS[budgetPostPayer(post)].bar} thin /></div>
                <p className="hidden text-right text-sm text-[#6b5c7b] lg:block"><span className={money}>{formatBudgetAmount(post.amountCents)}</span></p>
                <p className="hidden text-right text-sm lg:block"><span className={money}>{formatBudgetAmount(post.spentCents)}</span></p>
                <p className={"text-right text-sm font-bold " + (over ? "text-red-700" : "")}>
                  <span className="sr-only lg:hidden">Reste </span><span className={money}>{formatBudgetAmount(post.availableCents)}</span>
                </p>
                <p className="row-start-3 min-w-0 text-xs text-[#6b5c7b] lg:hidden">
                  <span className={money}>{formatBudgetAmount(post.spentCents)}</span> dépensés sur <span className={money}>{formatBudgetAmount(post.amountCents)}</span>
                </p>
                <div className="row-start-3 flex justify-end lg:row-start-auto">
                  {canAdd && <button type="button" className={smallButton} aria-label={"Ajouter une dépense sur " + post.label} onClick={() => onAdd(post.id)}>
                    <FaPlus aria-hidden="true" className="size-2.5" /> Dépense
                  </button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ReceiptButton({ url, expense }) {
  const [state, setState] = useState({ busy: false, error: "" });
  const open = async () => {
    setState({ busy: true, error: "" });
    try {
      await downloadSessionResource(url + "&justificatif=" + expense.id, expense.fileName);
      setState({ busy: false, error: "" });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <button type="button" className={smallButton} disabled={state.busy} onClick={open} title={state.error || expense.fileName}
      aria-label={"Télécharger le justificatif de " + expense.label}>
      <FaPaperclip aria-hidden="true" className={state.error ? "text-red-700" : ""} />{state.busy ? "…" : "Justif."}
    </button>
  );
}

function QuickValidate({ url, expense, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <button type="button" disabled={busy} title={error || "Valider la dépense"} className={smallButton + " !text-green-800 hover:!bg-green-50"} onClick={async () => {
      setBusy(true);
      setError("");
      try {
        await updateSessionResource(url, { action: "review", id: expense.id, status: "validated", note: "" });
        onChange("Dépense validée.");
      } catch (problem) {
        setError(problem.message);
        setBusy(false);
      }
    }}><FaCheck aria-hidden="true" />{error ? "Réessayer" : "Valider"}</button>
  );
}

function Chip({ active, onClick, children, tone = "" }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={"inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-bold transition "
        + (active ? "border-[#9c2a59] bg-[#9c2a59] text-white" : tone === "warning" ? "border-[#f6dfa4] bg-[#fff8e6] text-[#855609] hover:border-[#d9a93b]" : "border-[#e6dced] bg-white text-[#514361] hover:border-[#ba84ab]")}>
      {children}
    </button>
  );
}

function ExpenseJournal({ url, data, posts, filters, setFilters, people, onChange }) {
  const [opened, setOpened] = useState("");
  const office = data.scope === "office";
  const set = (patch) => setFilters((previous) => ({ ...previous, ...patch }));
  const toReview = data.expenses.filter((expense) => expense.status === "submitted");
  const rows = data.expenses.filter((expense) => {
    const post = posts.get(expense.postId);
    if (filters.payer && budgetPostPayer(post || {}) !== filters.payer) return false;
    if (filters.post && expense.postId !== filters.post) return false;
    if (filters.person && expense.spentBy !== filters.person) return false;
    return !filters.pending || expense.status === "submitted";
  });
  const shownCents = rows.filter(COUNTED).reduce((sum, expense) => sum + expense.amountCents, 0);
  const filtered = Boolean(filters.payer || filters.post || filters.person || filters.pending);

  return (
    <Card className="!p-0" as="section">
      <div id="budget-expense-journal" className="scroll-mt-28 space-y-3 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-bold">Toutes les dépenses</h3>
          <p className="text-sm text-[#6b5c7b]">{rows.length} {rows.length > 1 ? "dépenses" : "dépense"} · <strong className={"text-[#24173D] " + money}>{formatBudgetAmount(shownCents)}</strong></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {office && [["", "Tout"], ["office", "Siège"], ["direction", "Direction"]].map(([key, label]) => (
            <Chip key={key || "all"} active={filters.payer === key} onClick={() => set({ payer: key, post: "" })}>{label}</Chip>
          ))}
          {(office || toReview.length > 0) && (
            <Chip tone="warning" active={filters.pending} onClick={() => set({ pending: !filters.pending })}>À vérifier · {toReview.length}</Chip>
          )}
          <label>
            <span className="sr-only">Filtrer par poste</span>
            <select value={filters.post} onChange={(event) => set({ post: event.target.value })} className={select}>
              <option value="">Tous les postes</option>
              {[...posts.values()].filter((post) => !filters.payer || budgetPostPayer(post) === filters.payer).map((post) => (
                <option key={post.id} value={post.id}>{post.label}{office ? " · " + PAYERS[budgetPostPayer(post)].label : ""}</option>
              ))}
            </select>
          </label>
          {people.length > 1 && (
            <label>
              <span className="sr-only">Filtrer par personne</span>
              <select value={filters.person} onChange={(event) => set({ person: event.target.value })} className={select}>
                <option value="">Toutes les personnes</option>
                {people.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}
          {filtered && <button type="button" className={smallButton} onClick={() => setFilters({ payer: "", post: "", person: "", pending: false })}>Effacer les filtres</button>}
        </div>
      </div>
      {!rows.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucune dépense{filtered ? " pour ces filtres." : " enregistrée."}</p> : (
        <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
          {rows.map((expense) => {
            const post = posts.get(expense.postId);
            const payer = budgetPostPayer(post || {});
            const status = EXPENSE_STATUS[expense.status];
            const open = opened === expense.id;
            const review = data.canManage && expense.status === "submitted";
            const cancel = data.canManage && expense.status === "validated";
            const hasDetails = expense.reviewNote || review || cancel;
            const struck = !COUNTED(expense);
            return (
              <li key={expense.id} className={struck ? "bg-[#fbfafc]" : ""}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:px-5 lg:grid-cols-[5.5rem_minmax(0,1.6fr)_minmax(0,1fr)_7.5rem_6.5rem_12rem]">
                  <span className="col-span-2 text-xs text-[#6b5c7b] lg:col-span-1 lg:text-sm">{shortDate(expense.date)}</span>
                  <div className="min-w-0">
                    <p className={"truncate text-sm font-bold " + (struck ? "text-[#8a7d97] line-through" : "")}>{expense.label}</p>
                    <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-[#6b5c7b]">
                      {office && <span className={"size-2 shrink-0 rounded-full " + PAYERS[payer].bar} title={PAYERS[payer].label} />}
                      {post?.label || "Poste supprimé"}{expense.fromReport && " · fiche de frais"}
                    </p>
                  </div>
                  <p className={"text-right text-sm font-bold lg:hidden " + money + (struck ? " text-[#8a7d97] line-through" : "")}>{formatBudgetAmount(expense.amountCents)}</p>
                  <p className="min-w-0 truncate text-sm text-[#514361]" title={expense.author && expense.author !== expense.spentBy ? "Saisie par " + expense.author : undefined}>{expense.spentBy || "—"}</p>
                  <p className={"hidden text-right text-sm font-bold lg:block " + money + (struck ? " text-[#8a7d97] line-through" : "")}>{formatBudgetAmount(expense.amountCents)}</p>
                  <div className="flex justify-end lg:justify-start">{status && <Badge tone={status.tone}>{status.label}</Badge>}</div>
                  <div className="col-span-2 flex flex-wrap items-center justify-end gap-1 lg:col-span-1">
                    {expense.fileName && <ReceiptButton url={url} expense={expense} />}
                    {review && <QuickValidate url={url} expense={expense} onChange={onChange} />}
                    {hasDetails && <button type="button" className={smallButton} aria-expanded={open} aria-controls={"detail-" + expense.id}
                      aria-label={"Plus d’options pour " + expense.label} onClick={() => setOpened(open ? "" : expense.id)}>
                      <FaAngleDown aria-hidden="true" className={open ? "rotate-180" : ""} />
                    </button>}
                  </div>
                </div>
                {open && (
                  <div id={"detail-" + expense.id} className="space-y-3 bg-[#fbf6fb] px-4 py-3 sm:px-5">
                    {expense.author && expense.author !== expense.spentBy && <p className="text-sm text-[#6b5c7b]">Saisie par {expense.author}.</p>}
                    {expense.reviewNote && <p className="text-sm text-[#6b5c7b]">Motif : {expense.reviewNote}</p>}
                    {review && <ReviewActions id={"decider-" + expense.id} rejectLabel="Demander une correction" onReview={async (accepted, note) => {
                      await updateSessionResource(url, { action: "review", id: expense.id, status: accepted ? "validated" : "rejected", note });
                      setOpened("");
                      onChange(accepted ? "Dépense validée." : "Correction demandée.");
                    }} />}
                    {cancel && <ReviewActions id={"annuler-" + expense.id} canAccept={false} rejectLabel="Annuler la dépense" onReview={async (_, note) => {
                      await updateSessionResource(url, { action: "cancelExpense", id: expense.id, note });
                      setOpened("");
                      onChange("Dépense annulée.");
                    }} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export default function SessionBudget({ url, initialEdit = false, prepareFor = "" }) {
  const { data, error, refresh } = useSessionResource(url, 60000);
  const [editing, setEditing] = useState(initialEdit);
  const [filters, setFilters] = useState({ payer: "", post: "", person: "", pending: false });
  const [entryPost, setEntryPost] = useState("");
  const [focusSignal, setFocusSignal] = useState(0);
  const [notice, setNotice] = useState("");

  const view = useMemo(() => {
    if (!data) return null;
    const office = data.scope === "office";
    // Le siège voit les deux enveloppes ; la direction ne reçoit que la sienne (filtré côté serveur).
    const payers = office ? ["office", "direction"] : ["direction"];
    const groups = payers.map((payer) => ({
      payer, ...budgetSummary(data.posts.filter((post) => budgetPostPayer(post) === payer), data.expenses),
    }));
    const lines = groups.flatMap((group) => group.lines);
    const total = groups.reduce((sum, group) => ({
      amountCents: sum.amountCents + group.total.amountCents,
      spentCents: sum.spentCents + group.total.spentCents,
      pendingCents: sum.pendingCents + group.total.pendingCents,
      availableCents: sum.availableCents + group.total.availableCents,
    }), { amountCents: 0, spentCents: 0, pendingCents: 0, availableCents: 0 });
    const posts = new Map(data.posts.map((post) => [post.id, post]));
    const byPerson = new Map();
    for (const expense of data.expenses) {
      if (!COUNTED(expense) || !posts.has(expense.postId)) continue;
      const name = expense.spentBy || "—";
      const person = byPerson.get(name) || { name, cents: 0, count: 0, payers: new Set() };
      person.cents += expense.amountCents;
      person.count += 1;
      person.payers.add(budgetPostPayer(posts.get(expense.postId)));
      byPerson.set(name, person);
    }
    const spenders = [...byPerson.values()].sort((a, b) => b.cents - a.cents);
    const people = [...new Set([
      data.me, ...(data.directors || []).map((person) => person.name), ...data.expenses.map((expense) => expense.spentBy),
    ].filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    const entryLines = office ? lines : lines.filter((line) => budgetPostPayer(line) === "direction");
    const toReview = data.expenses.filter((expense) => expense.status === "submitted");
    return { office, groups, lines, total, posts, spenders, people, entryLines, toReview };
  }, [data]);

  if (!data || !view) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du budget…" />;
  const { office, groups, lines, total, posts, spenders, people, entryLines, toReview } = view;
  const canAdd = data.canSpend && (office || entryLines.length > 0);
  const assigned = data.directors?.find((person) => person.id === data.assignmentId);
  const suggested = [...new Set((data.projection?.model?.lines || []).map((line) => line.label.trim().slice(0, 80)).filter(Boolean))];
  const entryValue = entryPost === "new" || entryLines.some((line) => line.id === entryPost) ? entryPost : entryLines.length === 1 ? entryLines[0].id : "";

  const refreshWith = (text) => {
    setNotice(text);
    refresh();
  };
  const startExpense = (postId) => {
    setEntryPost(postId);
    setFocusSignal((value) => value + 1);
  };
  const showJournal = (patch) => {
    setFilters({ payer: "", post: "", person: "", pending: false, ...patch });
    document.getElementById("budget-expense-journal")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  return (
    <div className="min-w-0 space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      {office && (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#301c46] px-4 py-4 text-white sm:px-5">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold"><FaWallet aria-hidden="true" className="size-4 text-[#efbfd7]" />Budget du séjour</h2>
            {assigned && <p className="mt-1 text-sm text-[#e9daee]">Direction référente · {assigned.name}</p>}
          </div>
          {data.canManage && !editing && <button type="button" className={buttonSecondary} onClick={() => { setNotice(""); setEditing(true); }}>Répartir le budget</button>}
        </header>
      )}
      {notice && <p role="status" className="rounded-xl bg-green-50 px-4 py-2.5 text-sm font-semibold text-green-800">{notice}</p>}
      {editing && data.canManage && (
        <BudgetAllocationEditor url={url} data={data} prepareFor={prepareFor}
          onSave={() => { setEditing(false); refreshWith("Répartition enregistrée."); }} onCancel={() => setEditing(false)} />
      )}

      <div className={"grid gap-3 " + (office ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-2")}>
        {office && <EnvelopeCard title="Total du séjour" total={total} />}
        {groups.map((group) => <EnvelopeCard key={group.payer} title={office ? PAYERS[group.payer].label : "Enveloppe direction"} payer={group.payer} total={group.total} />)}
        <Spenders spenders={spenders} totalCents={total.spentCents} office={office} active={filters.person} onPick={(name) => showJournal({ person: name })} />
      </div>

      {office && toReview.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f6dfa4] bg-[#fff8e6] px-4 py-3 text-sm text-[#855609]">
          <p><strong>{toReview.length} {toReview.length > 1 ? "dépenses de la direction à vérifier" : "dépense de la direction à vérifier"}</strong> · {formatBudgetAmount(toReview.reduce((sum, expense) => sum + expense.amountCents, 0))}</p>
          <button type="button" className={smallButton + " !text-[#855609] hover:!bg-[#fdefc8]"} onClick={() => showJournal({ pending: true })}>Les voir</button>
        </div>
      )}

      {canAdd && !editing && (
        <BudgetExpenseEntry url={url} lines={entryLines} office={office} me={data.me || ""} people={people} suggested={suggested}
          postId={entryValue} onPostChange={setEntryPost} focusSignal={focusSignal} onSaved={() => { setNotice(""); refresh(); }} />
      )}

      <BudgetPosts lines={lines} office={office} canAdd={canAdd && !editing} onAdd={startExpense} onFocus={(id) => showJournal({ post: id })} />
      <ExpenseJournal url={url} data={data} posts={posts} filters={filters} setFilters={setFilters} people={people.filter((name) => data.expenses.some((expense) => expense.spentBy === name))} onChange={refreshWith} />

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
