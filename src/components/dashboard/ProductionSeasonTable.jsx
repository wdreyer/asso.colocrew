"use client";

import { useEffect, useMemo, useState } from "react";
import { FaArrowRight, FaMapMarkerAlt } from "react-icons/fa";
import { Badge, EmptyState } from "@/src/components/espace/ui";
import { computeProduction, computeProductionSession, currency } from "@/src/lib/productionBudget";
import { productionPlanIsValidated } from "@/src/lib/productionPlanning";
import { sessionFillState } from "@/src/lib/reservations";
import { formatDateRange } from "@/src/lib/sessionCatalog";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { isDatedStaySession, stayVisibility } from "@/src/lib/stayLifecycle";

// Période de vacances, d'après le mois de début de la première session.
const PERIODS = [
  { months: [1, 2, 3], label: "Hiver" },
  { months: [4, 5, 6], label: "Printemps" },
  { months: [7, 8, 9], label: "Été" },
  { months: [10, 11], label: "Toussaint" },
  { months: [12], label: "Noël" },
];
const UNDATED = "~";

function periodOf(startDate) {
  if (!startDate) return { key: UNDATED, label: "Dates à définir" };
  const index = PERIODS.findIndex((period) => period.months.includes(Number(startDate.slice(5, 7))));
  return { key: startDate.slice(0, 4) + "-" + index, label: PERIODS[index].label + " " + startDate.slice(0, 4) };
}

const STAGES = {
  idea: { label: "Idée", tone: "neutral" },
  validated: { label: "Validé", tone: "info" },
  selling: { label: "En vente", tone: "success" },
  archived: { label: "Archivé", tone: "neutral" },
};

function stageOf(plan, stay) {
  const visibility = stay ? stayVisibility(stay) : "";
  if (visibility === "archived") return "archived";
  if (visibility === "online") return "selling";
  return productionPlanIsValidated(plan, stay) ? "validated" : "idea";
}

/** Une ligne par séjour : ses dates (plan + sessions publiées), ses chiffres prévus et ses ventes. */
function rowFor(plan, stay, catalogSessions) {
  const dates = new Map(plan.sessions.filter(isDatedStaySession).map((date) => [date.startDate, { date }]));
  for (const session of catalogSessions) dates.set(session.startDate, { date: session, session });
  const sessions = [...dates.values()].sort((a, b) => a.date.startDate.localeCompare(b.date.startDate));
  const undated = plan.sessions.filter((date) => !isDatedStaySession(date)).length;

  const computations = plan.sessions.length
    ? plan.sessions.map((session) => computeProductionSession(plan, session))
    : [computeProduction(plan)];
  const children = computations.reduce((sum, item) => sum + item.childCount, 0);
  const revenue = computations.reduce((sum, item) => sum + item.revenue, 0);
  const expenses = computations.reduce((sum, item) => sum + item.totalExpenses, 0);
  const margin = Math.round((revenue - expenses) * 100) / 100;
  const filled = Number(plan.pricePerChild) > 0 && expenses > 0;

  return {
    plan, stay, sessions, undated,
    period: periodOf(sessions[0]?.date.startDate),
    stage: stageOf(plan, stay),
    children, revenue, margin, filled,
    marginRate: revenue > 0 ? (margin / revenue) * 100 : 0,
  };
}

function salesOf(row, counts) {
  const linked = row.sessions.filter(({ session }) => session);
  if (!linked.length || !counts) return null;
  return linked.reduce((sum, { session }) => {
    const fill = sessionFillState(session.capacity, counts[session.id]);
    return { validated: sum.validated + fill.validated, capacity: sum.capacity + fill.capacity };
  }, { validated: 0, capacity: 0 });
}

function SalesCell({ sales, loading, stage }) {
  if (stage !== "selling" && !sales?.validated) return <span className="text-[#9a8aa8]">—</span>;
  if (!sales) return <span className="text-xs text-[#6b5c7b]">{loading ? "…" : "—"}</span>;
  const rate = sales.capacity > 0 ? Math.min(Math.round((sales.validated / sales.capacity) * 100), 100) : null;
  return (
    <div className="min-w-24">
      <p className="tabular-nums"><strong>{sales.validated}</strong>{sales.capacity > 0 && <span className="text-[#6b5c7b]"> / {sales.capacity}</span>}</p>
      {rate != null && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#eee6f3]" aria-hidden="true">
          <div className="h-full rounded-full bg-[#2f855a]" style={{ width: rate + "%" }} />
        </div>
      )}
    </div>
  );
}

function defaultPeriod(periods, rows) {
  const today = new Date().toISOString().slice(0, 10);
  // La prochaine période à venir : celle dont une session n'est pas encore terminée.
  const upcoming = periods.find((period) => rows.some((row) => row.period.key === period.key
    && row.sessions.some(({ date }) => (date.endDate || date.startDate) >= today)));
  return (upcoming || periods.filter((period) => period.key !== UNDATED).at(-1) || periods[0])?.key || "";
}

export default function ProductionSeasonTable({ plans, staysByPlan, catalog, period, onPeriodChange, onOpen }) {
  const [counts, setCounts] = useState(null);
  const [salesError, setSalesError] = useState(false);

  const rows = useMemo(() => {
    const sessionsByStay = new Map();
    for (const session of catalog.sessions) {
      if (!sessionsByStay.has(session.sejourId)) sessionsByStay.set(session.sejourId, []);
      sessionsByStay.get(session.sejourId).push(session);
    }
    return plans.map((plan) => {
      const stay = staysByPlan.get(plan.id);
      return rowFor(plan, stay, sessionsByStay.get(stay?.id) || []);
    });
  }, [plans, staysByPlan, catalog.sessions]);

  const periods = useMemo(() => {
    const byKey = new Map(rows.map((row) => [row.period.key, row.period]));
    return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [rows]);
  const selected = periods.some((item) => item.key === period) ? period : defaultPeriod(periods, rows);

  const linkedSessions = rows.flatMap((row) => row.sessions.flatMap(({ session }) => session ? [session.id] : [])).sort().join(",");
  useEffect(() => {
    if (!linkedSessions) return;
    const controller = new AbortController();
    setSalesError(false);
    fetchSessionResource("/api/dashboard/production/occupancy", { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setCounts(result.counts || {}); })
      .catch(() => { if (!controller.signal.aborted) setSalesError(true); });
    return () => controller.abort();
  }, [linkedSessions]);

  if (!rows.length) return <EmptyState title="Aucun séjour">Crée un premier séjour avec « Nouveau séjour ».</EmptyState>;

  const order = { selling: 0, validated: 1, idea: 2, archived: 3 };
  const visible = rows.filter((row) => row.period.key === selected).sort((a, b) =>
    (a.sessions[0]?.date.startDate || "").localeCompare(b.sessions[0]?.date.startDate || "")
    || order[a.stage] - order[b.stage]
    || String(a.plan.name || "").localeCompare(String(b.plan.name || ""), "fr"));
  const loading = Boolean(linkedSessions) && counts === null && !salesError;
  const totals = visible.reduce((sum, row) => ({
    children: sum.children + row.children,
    revenue: sum.revenue + row.revenue,
    margin: sum.margin + row.margin,
    sold: sum.sold + (salesOf(row, counts)?.validated || 0),
  }), { children: 0, revenue: 0, margin: 0, sold: 0 });

  const heading = "border-b border-[#e7dcec] bg-[#fbf8fc] px-4 py-3 text-left text-xs font-bold text-[#655674]";
  const cell = "border-b border-[#eee6f3] px-4 py-3 align-middle text-sm text-[#24173D]";

  return (
    <div className="grid min-w-0 gap-4">
      <nav className="flex flex-wrap gap-2" aria-label="Périodes">
        {periods.map((item) => {
          const count = rows.filter((row) => row.period.key === item.key).length;
          const active = item.key === selected;
          return (
            <button key={item.key} type="button" aria-pressed={active} onClick={() => onPeriodChange(item.key)}
              className={"rounded-full border px-4 py-2 text-sm font-bold transition " + (active
                ? "border-[#B8336A] bg-[#B8336A] text-white"
                : "border-[#e4dcec] bg-white text-[#5b4d6b] hover:border-[#c89fbc]")}>
              {item.label} <span className={"ml-1 tabular-nums " + (active ? "text-white/80" : "text-[#9a8aa8]")}>{count}</span>
            </button>
          );
        })}
      </nav>

      <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e7dcec] bg-white shadow-sm" aria-label="Séjours de la période">
        <dl className="flex flex-wrap gap-x-8 gap-y-2 border-b border-[#eee6f3] px-4 py-3 text-sm sm:px-5">
          <div><dt className="text-xs text-[#6b5c7b]">Séjours</dt><dd className="font-bold tabular-nums">{visible.length}</dd></div>
          <div><dt className="text-xs text-[#6b5c7b]">Enfants prévus</dt><dd className="font-bold tabular-nums">{totals.children}</dd></div>
          <div><dt className="text-xs text-[#6b5c7b]">Recettes prévues</dt><dd className="font-bold tabular-nums">{currency(totals.revenue)}</dd></div>
          <div><dt className="text-xs text-[#6b5c7b]">Marge prévue</dt><dd className={"font-bold tabular-nums " + (totals.margin < 0 ? "text-[#b42318]" : "text-[#15803d]")}>{currency(totals.margin)}</dd></div>
          {linkedSessions && <div><dt className="text-xs text-[#6b5c7b]">Inscrits validés</dt><dd className="font-bold tabular-nums">{loading ? "…" : totals.sold}</dd></div>}
        </dl>
        {salesError && <p className="px-4 pt-3 text-sm text-red-700 sm:px-5" role="alert">Les ventes n’ont pas pu être chargées.</p>}
        <div className="overflow-x-auto" role="region" aria-label="Tableau des séjours" tabIndex={0}>
          <table className="w-full min-w-[860px] border-collapse">
            <thead>
              <tr>
                <th scope="col" className={heading}>Séjour</th>
                <th scope="col" className={heading}>Étape</th>
                <th scope="col" className={heading}>Sessions</th>
                <th scope="col" className={heading + " text-right"}>Enfants prévus</th>
                <th scope="col" className={heading + " text-right"}>Prix</th>
                <th scope="col" className={heading + " text-right"}>Marge prévue</th>
                <th scope="col" className={heading}>Inscrits</th>
                <th scope="col" className={heading}><span className="sr-only">Ouvrir</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const stage = STAGES[row.stage];
                const name = row.plan.name || "Séjour sans nom";
                return (
                  <tr key={row.plan.id} className="cursor-pointer hover:bg-[#fdfafd]" onClick={() => onOpen(row.plan.id)}>
                    <th scope="row" className={cell + " text-left"}>
                      <button type="button" className="text-left font-bold hover:underline" onClick={(event) => { event.stopPropagation(); onOpen(row.plan.id); }}>{name}</button>
                      {row.plan.location && <p className="mt-0.5 flex items-center gap-1 text-xs font-normal text-[#6b5c7b]"><FaMapMarkerAlt aria-hidden="true" className="shrink-0 text-[#9c2a59]" />{row.plan.location}</p>}
                    </th>
                    <td className={cell}><Badge tone={stage.tone}>{stage.label}</Badge></td>
                    <td className={cell}>
                      <div className="flex max-w-80 flex-wrap gap-1">
                        {row.sessions.map(({ date }) => (
                          <span key={date.startDate} className="whitespace-nowrap rounded-md bg-[#f3eff7] px-2 py-0.5 text-xs tabular-nums text-[#514361]">{formatDateRange(date.startDate, date.endDate)}</span>
                        ))}
                        {row.undated > 0 && <span className="rounded-md border border-dashed border-[#d6cbe0] px-2 py-0.5 text-xs text-[#6b5c7b]">{row.undated} à dater</span>}
                      </div>
                    </td>
                    <td className={cell + " text-right tabular-nums"}>{row.children || "—"}</td>
                    <td className={cell + " text-right tabular-nums"}>{Number(row.plan.pricePerChild) > 0 ? currency(row.plan.pricePerChild) : <span className="text-[#9a8aa8]">à fixer</span>}</td>
                    <td className={cell + " text-right tabular-nums"}>
                      {row.filled ? (
                        <>
                          <strong className={row.margin < 0 ? "text-[#b42318]" : "text-[#15803d]"}>{currency(row.margin)}</strong>
                          <p className="text-xs text-[#6b5c7b]">{row.marginRate.toFixed(0)} %</p>
                        </>
                      ) : <span className="text-[#9a8aa8]">à chiffrer</span>}
                    </td>
                    <td className={cell}><SalesCell sales={salesOf(row, counts)} loading={loading} stage={row.stage} /></td>
                    <td className={cell + " w-8 text-[#9c2a59]"}><FaArrowRight aria-hidden="true" className="size-3" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
