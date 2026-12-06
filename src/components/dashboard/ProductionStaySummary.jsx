"use client";

import { useEffect, useMemo, useState } from "react";
import { FaMapMarkerAlt, FaPen } from "react-icons/fa";
import { Badge } from "@/src/components/espace/ui";
import { isSessionFull, isUpcomingSession } from "@/src/lib/availability";
import { amount, computeProductionSession, currency } from "@/src/lib/productionBudget";
import { sessionFillState } from "@/src/lib/reservations";
import { formatDateRange } from "@/src/lib/sessionCatalog";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { isDatedStaySession, stayVisibility } from "@/src/lib/stayLifecycle";

function saleBadge(stay, session) {
  if (!session) return { label: "Non publiée", tone: "neutral" };
  const visibility = stayVisibility(stay);
  if (visibility !== "online") return { label: visibility === "offline" ? "Hors ligne" : "Non publiée", tone: "neutral" };
  if (!isUpcomingSession(session)) return { label: "Close", tone: "neutral" };
  if (isSessionFull(session.raw)) return { label: "Complète", tone: "warning" };
  return { label: "En vente", tone: "success" };
}

function Tile({ label, value, sub, tone }) {
  return (
    <div className="rounded-xl border border-[#e7dcec] bg-white p-4">
      <p className="text-xs font-bold text-[#6b5c7b]">{label}</p>
      <p className={"mt-1 text-2xl font-bold tabular-nums " + (tone === "bad" ? "text-[#b42318]" : tone === "good" ? "text-[#15803d]" : "text-[#24173D]")}>{value}</p>
      {sub && <p className="mt-1 text-xs text-[#6b5c7b]">{sub}</p>}
    </div>
  );
}

/**
 * Fiche d'un séjour validé, en lecture : prévu (plan de production) et réel (inscriptions,
 * ventes, budget des sessions). La modification passe par « Modifier le plan ».
 */
export default function ProductionStaySummary({ plan, stay, catalogSessions, breakEvenChildren, onEdit, publishSection }) {
  const [counts, setCounts] = useState(null);
  const [error, setError] = useState(false);

  const rows = useMemo(() => {
    const published = new Map(catalogSessions.map((session) => [session.startDate, session]));
    const planned = plan.sessions.map((date) => ({ date, session: published.get(date.startDate), computed: computeProductionSession(plan, date) }));
    const known = new Set(plan.sessions.map((date) => date.startDate));
    // Sessions publiées sur la fiche sans équivalent dans le plan : affichées sans prévisionnel.
    for (const session of catalogSessions) if (!known.has(session.startDate)) planned.push({ date: session, session, computed: null });
    return planned.sort((a, b) => String(a.date.startDate || "9999").localeCompare(String(b.date.startDate || "9999")));
  }, [plan, catalogSessions]);

  const linked = rows.filter((row) => row.session).map((row) => row.session.id).sort().join(",");
  useEffect(() => {
    if (!linked) return;
    const controller = new AbortController();
    setError(false);
    fetchSessionResource("/api/dashboard/production/occupancy", { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setCounts(result.counts || {}); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [linked]);

  const loading = Boolean(linked) && counts === null && !error;
  const planned = rows.reduce((sum, { computed }) => computed ? {
    children: sum.children + computed.childCount,
    revenue: sum.revenue + computed.revenue,
    expenses: sum.expenses + computed.totalExpenses,
    office: sum.office + computed.officeExpenses,
    direction: sum.direction + computed.directionExpenses,
  } : sum, { children: 0, revenue: 0, expenses: 0, office: 0, direction: 0 });
  const plannedMargin = planned.revenue - planned.expenses;
  const actual = rows.reduce((sum, { session }) => {
    const count = session && counts?.[session.id];
    if (!count) return sum;
    const fill = sessionFillState(session.capacity, count);
    return {
      validated: sum.validated + fill.validated,
      capacity: sum.capacity + fill.capacity,
      waitlist: sum.waitlist + (count.waitlist || 0),
      stay: sum.stay + (count.sales?.stay || 0),
      transport: sum.transport + (count.sales?.transport || 0),
      unpriced: sum.unpriced + (count.sales?.unpriced || 0),
      spent: sum.spent + (count.budget?.spent || 0),
      directionAllocated: sum.directionAllocated + (count.budget?.direction?.allocated || 0),
      directionSpent: sum.directionSpent + (count.budget?.direction?.spent || 0),
    };
  }, { validated: 0, capacity: 0, waitlist: 0, stay: 0, transport: 0, unpriced: 0, spent: 0, directionAllocated: 0, directionSpent: 0 });
  const rate = actual.capacity > 0 ? Math.min(Math.round((actual.validated / actual.capacity) * 100), 100) : null;

  const categories = useMemo(() => {
    const byLabel = new Map();
    for (const { computed } of rows) {
      for (const category of computed?.categories || []) byLabel.set(category.label, (byLabel.get(category.label) || 0) + amount(category.total));
    }
    return [...byLabel.entries()].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);
  }, [rows]);

  const visibility = stay ? stayVisibility(stay) : "";
  const cell = "border-b border-[#eee6f3] px-3 py-2.5 text-sm tabular-nums";
  const head = "border-b border-[#e7dcec] bg-[#fbf8fc] px-3 py-2 text-left text-xs font-bold text-[#655674]";

  return (
    <div className="production-main grid min-w-0 gap-4">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#e7dcec] bg-white p-4 shadow-sm sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-xl font-bold text-[#24173D] sm:text-2xl">{plan.name || "Séjour sans nom"}</h2>
            <Badge tone={visibility === "online" ? "success" : "info"}>{visibility === "online" ? "En vente" : "Validé"}</Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#6b5c7b]">
            {plan.location && <span className="flex items-center gap-1"><FaMapMarkerAlt aria-hidden="true" className="text-[#9c2a59]" />{plan.location}</span>}
            {plan.ageGroups?.length > 0 && <span>{plan.ageGroups.join(", ")}</span>}
            <span>{plan.days || 0} jours</span>
            {amount(plan.pricePerChild) > 0 && <span>{currency(plan.pricePerChild)} / enfant hors transport</span>}
          </p>
        </div>
        <button type="button" className="dash-btn dash-btn-primary inline-flex items-center gap-2" onClick={onEdit}><FaPen aria-hidden="true" className="size-3" /> Modifier le plan</button>
      </header>

      {error && <p className="text-sm text-red-700" role="alert">Les inscriptions et les ventes n’ont pas pu être chargées.</p>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Chiffres clés">
        <div className="rounded-xl border border-[#e7dcec] bg-white p-4">
          <p className="text-xs font-bold text-[#6b5c7b]">Inscrits validés</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#24173D]">{loading ? "…" : actual.validated}{actual.capacity > 0 && <span className="text-base text-[#6b5c7b]"> / {actual.capacity}</span>}</p>
          {rate != null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eee6f3]" aria-hidden="true"><div className="h-full rounded-full bg-[#2f855a]" style={{ width: rate + "%" }} /></div>}
          <p className="mt-1 text-xs text-[#6b5c7b]">
            {planned.children} prévus{actual.waitlist > 0 && " · " + actual.waitlist + " en liste d’attente"}
            {breakEvenChildren != null && " · rentable dès " + breakEvenChildren + " / session"}
          </p>
        </div>
        <Tile label="Chiffre d’affaires validé" value={loading ? "…" : currency(actual.stay + actual.transport)}
          sub={`séjour ${currency(actual.stay)} · transport ${currency(actual.transport)} · prévu ${currency(planned.revenue)} hors transport`
            + (actual.unpriced ? ` · ${actual.unpriced} dossier${actual.unpriced > 1 ? "s" : ""} sans devis` : "")} />
        <Tile label="Dépenses prévues" value={currency(planned.expenses)}
          sub={`siège ${currency(planned.office)} · direction ${currency(planned.direction)}`
            + (linked ? ` · saisies : ${loading ? "…" : currency(actual.spent)}` : "")} />
        <Tile label="Enveloppe direction" value={currency(planned.direction)}
          sub={!linked ? "prévue, sessions pas encore publiées" : loading ? "…"
            : `accordée ${currency(actual.directionAllocated)} · dépensée ${currency(actual.directionSpent)}`} />
        <Tile label="Marge prévue" value={currency(plannedMargin)} tone={plannedMargin < 0 ? "bad" : "good"}
          sub={planned.revenue > 0 ? ((plannedMargin / planned.revenue) * 100).toFixed(1) + " % des recettes prévues" : "prix à fixer"} />
      </section>

      <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e7dcec] bg-white shadow-sm" aria-labelledby="summary-sessions">
        <h3 id="summary-sessions" className="px-4 pt-4 text-base font-bold text-[#24173D] sm:px-5">Sessions</h3>
        <div className="mt-3 overflow-x-auto" role="region" aria-label="Sessions du séjour" tabIndex={0}>
          <table className="w-full min-w-[960px] border-collapse">
            <thead>
              <tr>
                <th scope="col" className={head}>Dates</th>
                <th scope="col" className={head}>Vente</th>
                <th scope="col" className={head + " text-right"}>Inscrits</th>
                <th scope="col" className={head + " text-right"}>Attente</th>
                <th scope="col" className={head + " text-right"}>CA séjour</th>
                <th scope="col" className={head + " text-right"}>CA transport</th>
                <th scope="col" className={head + " text-right"}>Dépenses saisies</th>
                <th scope="col" className={head + " text-right"}>Enveloppe direction</th>
                <th scope="col" className={head + " text-right"}>Prévu : enfants</th>
                <th scope="col" className={head + " text-right"}>Prévu : marge</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ date, session, computed }, index) => {
                const count = session && counts?.[session.id];
                const fill = count && sessionFillState(session.capacity, count);
                const badge = saleBadge(stay, session);
                return (
                  <tr key={(date.startDate || "undated") + index}>
                    <td className={cell + " whitespace-nowrap font-bold"}>{isDatedStaySession(date) ? formatDateRange(date.startDate, date.endDate) : "Dates à définir"}</td>
                    <td className={cell}><Badge tone={badge.tone}>{badge.label}</Badge></td>
                    <td className={cell + " text-right"}>{fill ? <>{fill.validated}{fill.capacity > 0 && <span className="text-[#6b5c7b]"> / {fill.capacity}</span>}</> : session && loading ? "…" : "—"}</td>
                    <td className={cell + " text-right"}>{count?.waitlist || "—"}</td>
                    <td className={cell + " text-right"}>{count ? currency(count.sales?.stay || 0) : "—"}</td>
                    <td className={cell + " text-right"}>{count ? currency(count.sales?.transport || 0) : "—"}</td>
                    <td className={cell + " text-right"}>{count?.budget ? currency(count.budget.spent) : "—"}</td>
                    <td className={cell + " text-right"}>
                      {count?.budget?.configured
                        ? <>{currency(count.budget.direction.spent)}<span className="text-[#6b5c7b]"> / {currency(count.budget.direction.allocated)}</span></>
                        : computed ? <span className="text-[#6b5c7b]">prévu {currency(computed.directionExpenses)}</span> : "—"}
                    </td>
                    <td className={cell + " text-right"}>{computed ? computed.childCount : "—"}</td>
                    <td className={cell + " text-right " + (computed && computed.margin < 0 ? "text-[#b42318]" : "")}>{computed ? currency(computed.margin) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#e7dcec] bg-white p-4 shadow-sm sm:p-5" aria-labelledby="summary-expenses">
          <h3 id="summary-expenses" className="text-base font-bold text-[#24173D]">Dépenses prévues par poste</h3>
          <table className="mt-3 w-full border-collapse">
            <tbody>
              {categories.map(({ label, total }) => (
                <tr key={label}>
                  <td className="border-b border-[#eee6f3] py-2 text-sm">{label}</td>
                  <td className="border-b border-[#eee6f3] py-2 text-right text-sm tabular-nums">{currency(total)}</td>
                  <td className="w-16 border-b border-[#eee6f3] py-2 text-right text-xs tabular-nums text-[#6b5c7b]">{planned.expenses > 0 ? ((total / planned.expenses) * 100).toFixed(0) + " %" : ""}</td>
                </tr>
              ))}
              <tr>
                <td className="py-2 text-sm font-bold">Total</td>
                <td className="py-2 text-right text-sm font-bold tabular-nums">{currency(planned.expenses)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </section>
        <section className="rounded-2xl border border-[#e7dcec] bg-white p-4 shadow-sm sm:p-5" aria-labelledby="summary-notes">
          <h3 id="summary-notes" className="text-base font-bold text-[#24173D]">Notes de production</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm text-[#514361]">{plan.notes?.trim() || "Aucune note."}</p>
        </section>
      </div>

      {publishSection}
    </div>
  );
}
