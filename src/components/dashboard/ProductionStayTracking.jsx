"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge, EmptyState } from "@/src/components/espace/ui";
import { isSessionFull, isUpcomingSession } from "@/src/lib/availability";
import { sessionDashboardHref } from "@/src/lib/dashboardSessions";
import { currency } from "@/src/lib/productionBudget";
import { productionPlanIsValidated } from "@/src/lib/productionPlanning";
import { sessionFillState } from "@/src/lib/reservations";
import { useSeasons } from "@/src/lib/seasons";
import { formatDateRange } from "@/src/lib/sessionCatalog";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { isDatedStaySession, stayVisibility } from "@/src/lib/stayLifecycle";

function saleStatus(stay, session) {
  if (!stay) return { label: "Sans fiche", tone: "neutral" };
  const visibility = stayVisibility(stay);
  if (visibility === "archived") return { label: "Archivée", tone: "neutral" };
  if (visibility === "draft") return { label: "Brouillon", tone: "neutral" };
  if (visibility === "offline") return { label: "Hors ligne", tone: "warning" };
  if (!session) return { label: "Session non publiée", tone: "neutral" };
  if (!isUpcomingSession(session)) return { label: "Inscriptions closes", tone: "neutral" };
  if (isSessionFull(session.raw)) return { label: "Réservations fermées", tone: "warning" };
  return { label: "En vente", tone: "success" };
}

function fillLabel(session, count, loading, plannedCapacity) {
  if (!session) return <span className="text-[#6b5c7b]">—</span>;
  const fill = count && sessionFillState(session.capacity, count);
  const markedFull = session.availabilityStatus === "full";

  return (
    <div className="space-y-1">
      {(markedFull || fill?.full) && <Badge tone="warning">Complet</Badge>}
      {fill ? (
        <p className="text-xs tabular-nums text-[#514361]">
          <strong>{fill.validated}{fill.capacity > 0 && " / " + fill.capacity}</strong> {fill.validated === 1 ? "validé" : "validés"}
        </p>
      ) : <p className="text-xs text-[#6b5c7b]">{loading ? "Chargement…" : "Indisponible"}</p>}
      {fill && !markedFull && (fill.capacity <= 0
        ? <p className="text-xs text-[#6b5c7b]">{plannedCapacity > 0 ? plannedCapacity + " places prévues · jauge à renseigner" : "Jauge à renseigner"}</p>
        : !fill.full && <p className="text-xs text-[#6b5c7b]">{fill.remaining} {fill.remaining === 1 ? "place restante" : "places restantes"}</p>)}
      {count?.waitlist > 0 && <p className="text-xs text-[#6b5c7b]">{count.waitlist} en liste d’attente</p>}
    </div>
  );
}

function salesLabel(session, count, loading) {
  if (!session) return <span className="text-[#6b5c7b]">—</span>;
  const sales = count?.sales;
  if (!sales) return <span className="text-xs text-[#6b5c7b]">{loading ? "Chargement…" : "—"}</span>;
  const received = Number(count?.received) || 0;
  const spent = Number(count?.budget?.spent) || 0;
  // Trésorerie de la session : argent reçu (tous payeurs) et dépensé, même sans inscription validée.
  const cash = (received > 0 || spent > 0) && (
    <>
      <dt className="mt-1 border-t border-[#eee6f3] pt-1">Reçu</dt><dd className="mt-1 border-t border-[#eee6f3] pt-1 text-right font-bold text-[#15803d]">{currency(received)}</dd>
      <dt>Dépensé</dt><dd className="text-right font-bold text-[#24173D]">{currency(spent)}</dd>
      <dt>Solde</dt><dd className={"text-right font-bold " + (received - spent < 0 ? "text-red-700" : "text-[#15803d]")}>{currency(received - spent)}</dd>
    </>
  );
  if (!sales.priced && !sales.unpriced) {
    return cash ? <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-xs tabular-nums text-[#514361]"><dd className="col-span-2 text-[#6b5c7b]">Aucune inscription validée</dd>{cash}</dl>
      : <span className="text-xs text-[#6b5c7b]">Aucune inscription validée</span>;
  }
  return (
    <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-xs tabular-nums text-[#514361]">
      <dt>Séjour</dt><dd className="text-right font-bold text-[#24173D]">{currency(sales.stay)}</dd>
      {sales.averageStay > 0 && <><dt title="Prix du séjour après remise, sans le transport, par enfant validé">Prix moyen</dt><dd className="text-right font-bold text-[#24173D]">{currency(sales.averageStay)}</dd></>}
      <dt>Transport</dt><dd className="text-right font-bold text-[#24173D]">{currency(sales.transport)}</dd>
      {sales.unpriced > 0 && <dd className="col-span-2 text-[#b45309]">{sales.unpriced} dossier{sales.unpriced > 1 ? "s" : ""} sans devis</dd>}
      {cash}
    </dl>
  );
}

/** Transport vendu (inscriptions validées) : total du séjour, puis par ville. */
function TransportByStay({ groups, counts, loading }) {
  const stays = groups.map(({ plan, rows }) => {
    const byCity = new Map();
    let total = 0;
    for (const { session } of rows) {
      const sales = session && counts?.[session.id]?.sales;
      if (!sales) continue;
      total += sales.transport;
      for (const [city, entry] of Object.entries(sales.byCity || {})) {
        const current = byCity.get(city) || { amount: 0, children: 0 };
        byCity.set(city, { amount: current.amount + entry.amount, children: current.children + entry.children });
      }
    }
    const cities = [...byCity.entries()].map(([city, entry]) => ({ city, ...entry })).sort((a, b) => b.amount - a.amount || a.city.localeCompare(b.city, "fr"));
    return { plan, total: Math.round(total * 100) / 100, cities, hasSessions: rows.some(({ session }) => session) };
  }).filter(({ hasSessions }) => hasSessions);
  if (!stays.length) return null;

  return (
    <section className="mt-5 min-w-0 rounded-2xl border border-[#e7dcec] bg-white p-4 shadow-sm sm:p-5" aria-labelledby="production-transport-title">
      <h2 id="production-transport-title" className="text-lg font-bold text-[#24173D]">Transport par séjour</h2>
      <p className="mt-1 text-sm text-[#6b5c7b]">Montants transport des inscriptions validées. Un aller et un retour par deux villes différentes comptent pour moitié dans chacune.</p>
      {loading ? <p className="mt-3 text-sm text-[#6b5c7b]">Chargement…</p> : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {stays.map(({ plan, total, cities }) => (
            <article key={plan.id} className="rounded-xl border border-[#eee6f3] bg-[#fdfafd] p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="break-words font-bold text-[#24173D]">{plan.name || "Séjour sans nom"}</h3>
                <strong className="whitespace-nowrap tabular-nums text-[#9c2a59]">{currency(total)}</strong>
              </div>
              {cities.length ? (
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[#6b5c7b]"><th className="pb-1 font-bold">Ville</th><th className="pb-1 text-right font-bold">Enfants</th><th className="pb-1 text-right font-bold">Transport</th></tr>
                  </thead>
                  <tbody>
                    {cities.map(({ city, amount, children }) => (
                      <tr key={city} className="border-t border-[#eee6f3]">
                        <td className="py-1.5 pr-2">{city}</td>
                        <td className="py-1.5 text-right tabular-nums">{children}</td>
                        <td className="py-1.5 text-right font-bold tabular-nums">{currency(amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="mt-2 text-sm text-[#6b5c7b]">Aucun transport vendu pour l’instant.</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default function ProductionStayTracking({ plans, staysByPlan, catalog, canOpenOperations, onOpen }) {
  const { archivedSeasons } = useSeasons();
  const [results, setResults] = useState({ counts: null, error: false });
  const [refresh, setRefresh] = useState(0);
  const groups = useMemo(() => {
    const sessionsByStay = new Map();
    for (const session of catalog.sessions) {
      if (!sessionsByStay.has(session.sejourId)) sessionsByStay.set(session.sejourId, []);
      sessionsByStay.get(session.sejourId).push(session);
    }
    return plans.map((plan) => {
      const stay = staysByPlan.get(plan.id);
      const sessions = sessionsByStay.get(stay?.id) || [];
      const dates = new Map(plan.sessions.filter(isDatedStaySession).map((date) => [date.startDate, { date }]));
      for (const session of sessions) dates.set(session.startDate, { date: session, session });
      const rows = [...dates.values()].sort((a, b) => a.date.startDate.localeCompare(b.date.startDate));
      const undated = plan.sessions.filter((date) => !isDatedStaySession(date)).length;
      if (undated || !rows.length) rows.push({ undated });
      return { plan, stay, rows };
    }).sort((a, b) => {
      const firstA = a.rows[0].date?.startDate || "9999";
      const firstB = b.rows[0].date?.startDate || "9999";
      return firstA.localeCompare(firstB) || (a.plan.name || "").localeCompare(b.plan.name || "", "fr");
    });
  }, [plans, staysByPlan, catalog.sessions]);

  const linkedSessions = groups.flatMap(({ rows }) => rows.flatMap(({ session }) => session ? [session.id] : [])).sort().join(",");
  useEffect(() => {
    if (!linkedSessions) return;
    const controller = new AbortController();
    setResults({ counts: null, error: false });
    fetchSessionResource("/api/dashboard/production/occupancy", { signal: controller.signal })
      .then(({ counts }) => { if (!controller.signal.aborted) setResults({ counts, error: false }); })
      .catch(() => { if (!controller.signal.aborted) setResults({ counts: null, error: true }); });
    return () => controller.abort();
  }, [linkedSessions, refresh]);

  if (!groups.length) return <EmptyState title="Aucun séjour à suivre" />;

  const loading = results.counts === null && !results.error;
  const heading = "border-b border-[#e7dcec] bg-[#fbf8fc] px-4 py-3 text-left text-xs font-bold text-[#655674]";
  const cell = "border-b border-[#eee6f3] px-4 py-3 align-top text-sm text-[#24173D]";

  return (
    <>
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e7dcec] bg-white shadow-sm" aria-labelledby="production-tracking-title">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
        <div>
          <h2 id="production-tracking-title" className="text-lg font-bold text-[#24173D]">Suivi des séjours</h2>
          <p className="mt-1 text-sm text-[#6b5c7b]">Vente, places, chiffre séjour et transport, et préparation pour chaque session.</p>
        </div>
        {linkedSessions && <button type="button" className="dash-btn" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Actualiser les places</button>}
      </div>
      {results.error && <p className="px-4 pb-3 text-sm text-red-700 sm:px-5" role="alert">Impossible de charger le remplissage. Tu peux réessayer avec « Actualiser les places ».</p>}
      <div className="overflow-x-auto" role="region" aria-label="Tableau du suivi des séjours" tabIndex={0}>
        <table className="w-full min-w-[820px] border-collapse" aria-labelledby="production-tracking-title">
          <thead>
            <tr>
              <th scope="col" className={heading}>Séjour</th>
              <th scope="col" className={heading}>Session</th>
              <th scope="col" className={heading}>Vente</th>
              <th scope="col" className={heading}>Remplissage</th>
              <th scope="col" className={heading}>Ventes et trésorerie</th>
              <th scope="col" className={heading}>Opérationnel</th>
            </tr>
          </thead>
          {groups.map(({ plan, stay, rows }) => {
            const validated = productionPlanIsValidated(plan, stay);
            return (
              <tbody key={plan.id} className="border-b border-[#e7dcec] last:border-0">
                {rows.map(({ date, session, undated }, index) => {
                  const sale = saleStatus(stay, session);
                  const seasonArchived = archivedSeasons.has(session?.season);
                  const operational = session?.operational;
                  return (
                    <tr key={date?.startDate || "undated"} className="hover:bg-[#fdfafd]">
                      {index === 0 && (
                        <th scope="rowgroup" rowSpan={rows.length} className={cell + " min-w-40 text-left"}>
                          <button type="button" className="production-link-button break-words text-left" onClick={() => onOpen(plan.id)}>
                            {plan.name || "Séjour sans nom"}
                          </button>
                          <p className="mt-1 text-xs font-normal text-[#6b5c7b]">{validated ? "Validé" : "Idée"}</p>
                        </th>
                      )}
                      <td className={cell}>
                        {date ? <span className="whitespace-nowrap">{formatDateRange(date.startDate, date.endDate)}</span> : undated > 1 ? undated + " sessions à dater" : "Sans dates"}
                        {session?.week && <p className="mt-1 text-xs text-[#6b5c7b]">{session.week}</p>}
                      </td>
                      <td className={cell}><Badge tone={sale.tone}>{sale.label}</Badge></td>
                      <td className={cell}>{fillLabel(session, results.counts?.[session?.id], loading, plan.maxChildren)}</td>
                      <td className={cell}>{salesLabel(session, results.counts?.[session?.id], loading)}</td>
                      <td className={cell}>
                        <Badge tone={operational && !seasonArchived ? "info" : "neutral"}>
                          {seasonArchived || stayVisibility(stay) === "archived" ? "Archivé" : operational ? "Actif" : "Non activé"}
                        </Badge>
                        {operational && canOpenOperations && (
                          <Link href={sessionDashboardHref(session.id)} className="mt-1 block text-xs font-bold text-[#9c2a59] hover:underline">
                            Ouvrir la session
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
    </section>
    <TransportByStay groups={groups} counts={results.counts} loading={loading} />
    </>
  );
}
