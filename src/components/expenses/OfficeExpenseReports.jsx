"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FaExclamationTriangle, FaTimes } from "react-icons/fa";
import { Card, EmptyState, inputClass, Loader } from "@/src/components/espace/ui";
import { SessionProblem, shortDate, useSessionResource } from "@/src/components/session/SessionOperationsUi";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import ExpenseReportView, { ReportStatus } from "./ExpenseReportView";

const API = "/api/frais?espace=bureau";
const VIEWS = [
  { key: "review", label: "À valider", statuses: ["direction_approved", "submitted"] },
  { key: "pay", label: "À rembourser", statuses: ["approved"] },
  { key: "fix", label: "À corriger", statuses: ["rejected"] },
  { key: "paid", label: "Remboursées", statuses: ["paid"] },
  { key: "all", label: "Toutes", statuses: null },
];

function Tile({ label, count, cents, tone, onClick, active }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={"rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-[#ba84ab] " + (active ? "border-[#9c2a59] ring-1 ring-[#9c2a59]" : "border-[#ece3f3]")}>
      <p className="text-sm font-bold text-[#584369]">{label}</p>
      <p className={"mt-1 text-2xl font-bold tabular-nums " + tone}>{formatBudgetAmount(cents)}</p>
      <p className="text-xs text-[#6b5c7b]">{count} {count > 1 ? "fiches" : "fiche"}</p>
    </button>
  );
}

/** Fiches de frais envoyées par l'équipe : validation, imputation au budget du séjour et remboursement. */
export default function OfficeExpenseReports() {
  const { data, error, refresh } = useSessionResource(API, 60000);
  const [view, setView] = useState("review");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState("");

  const groups = useMemo(() => Object.fromEntries(VIEWS.map((entry) => {
    const list = (data?.reports || []).filter((report) => !entry.statuses || entry.statuses.includes(report.status));
    return [entry.key, { list, cents: list.reduce((sum, report) => sum + report.totalCents, 0) }];
  })), [data]);

  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement des fiches de frais…" />;
  const needle = search.trim().toLocaleLowerCase("fr");
  const rows = groups[view].list.filter((report) => !needle
    || [report.memberName, report.sessionLabel, report.title].some((value) => String(value || "").toLocaleLowerCase("fr").includes(needle)));
  const waitingDirection = groups.review.list.filter((report) => report.status === "submitted").length;

  const modal = opened && typeof document !== "undefined" && createPortal(
    <div className="fixed inset-0 z-[1200] flex items-start justify-center overflow-y-auto bg-[#14102a]/55 p-0 sm:p-6"
      onClick={(event) => event.target === event.currentTarget && setOpened("")}>
      <div role="dialog" aria-modal="true" aria-label="Fiche de frais" className="relative min-h-full w-full max-w-3xl bg-[#f8f2fb] p-4 sm:min-h-0 sm:rounded-2xl sm:p-6">
        <button type="button" onClick={() => setOpened("")} aria-label="Fermer"
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-white text-[#584369] shadow hover:text-[#9c2a59]"><FaTimes aria-hidden="true" /></button>
        <ExpenseReportView key={opened} url={"/api/frais/" + encodeURIComponent(opened) + "?espace=bureau"} onChanged={refresh} />
      </div>
    </div>,
    document.body,
  );

  return (
    <div className="dash-page space-y-4 text-[#24173D]">
      {modal}
      <header className="dash-page-header">
        <h1>Fiches de frais</h1>
        <p>Les frais avancés par l’équipe : accord de la direction, validation du siège, puis remboursement. Une fois validées, les dépenses d’un séjour comptent dans son budget.</p>
      </header>
      <SessionProblem error={error} retry={refresh} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="À valider" count={groups.review.list.length} cents={groups.review.cents} tone="text-[#855609]" active={view === "review"} onClick={() => setView("review")} />
        <Tile label="À rembourser" count={groups.pay.list.length} cents={groups.pay.cents} tone="text-[#B8336A]" active={view === "pay"} onClick={() => setView("pay")} />
        <Tile label="À corriger par l’équipe" count={groups.fix.list.length} cents={groups.fix.cents} tone="text-red-700" active={view === "fix"} onClick={() => setView("fix")} />
        <Tile label="Remboursées" count={groups.paid.list.length} cents={groups.paid.cents} tone="text-green-800" active={view === "paid"} onClick={() => setView("paid")} />
      </div>

      <Card className="!p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap gap-1.5">
            {VIEWS.map((entry) => (
              <button key={entry.key} type="button" aria-pressed={view === entry.key} onClick={() => setView(entry.key)}
                className={"min-h-8 rounded-full border px-3 text-sm font-bold " + (view === entry.key ? "border-[#9c2a59] bg-[#9c2a59] text-white" : "border-[#e6dced] bg-white text-[#514361] hover:border-[#ba84ab]")}>
                {entry.label} · {groups[entry.key].list.length}
              </button>
            ))}
          </div>
          <label className="w-full sm:w-64">
            <span className="sr-only">Rechercher</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Personne ou séjour" className={inputClass + " !py-2 !text-sm"} />
          </label>
        </div>
        {view === "review" && waitingDirection > 0 && (
          <p className="border-t border-[#eee6f3] px-4 py-2 text-xs text-[#855609] sm:px-5">{waitingDirection} {waitingDirection > 1 ? "fiches attendent" : "fiche attend"} encore l’accord de la direction : vous pouvez les valider quand même.</p>
        )}
        {!rows.length ? <div className="border-t border-[#eee6f3] p-4"><EmptyState title="Aucune fiche ici" /></div> : (
          <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
            {rows.map((report) => (
              <li key={report.id}>
                <button type="button" onClick={() => setOpened(report.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-[#fdf9fc] sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_7rem_8rem_12rem]">
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{report.memberName}</span>
                    {!data.bankReady[report.memberId] && <span className="flex items-center gap-1 text-xs font-semibold text-[#855609]"><FaExclamationTriangle aria-hidden="true" /> RIB manquant</span>}
                  </span>
                  <span className="text-right font-bold tabular-nums lg:order-4">{formatBudgetAmount(report.totalCents)}</span>
                  <span className="min-w-0 truncate text-sm text-[#514361] lg:order-2">{report.title || report.sessionLabel}{report.title && report.sessionLabel ? " · " + report.sessionLabel : !report.sessionId ? " · hors séjour" : ""}</span>
                  <span className="text-right text-xs text-[#6b5c7b] lg:order-3 lg:text-left">{report.lines.length} dép. · {shortDate(report.submittedAt || report.createdAt)}</span>
                  <span className="col-span-2 lg:order-5 lg:col-span-1 lg:text-right"><ReportStatus status={report.status} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
