
"use client";

import { useState } from "react";
import Link from "next/link";
import { FaArrowRight, FaCalendarAlt, FaMapMarkerAlt } from "react-icons/fa";
import { Badge, EmptyState, Loader } from "@/src/components/espace/ui";
import { useSessionCatalog, formatDateRange } from "@/src/lib/sessions";
import { useSeasons } from "@/src/lib/seasons";
import { operationalSessionStatus, sessionDashboardHref } from "@/src/lib/dashboardSessions";
import { todayIso } from "@/src/components/espace/format";

export default function OperationalSessionDirectory({ initialSeason }) {
  const { activeSeason, archivedSeasons, seasons, loading: seasonsLoading } = useSeasons();
  const catalog = useSessionCatalog();
  const [pickedSeason, setPickedSeason] = useState(initialSeason);
  const options = [...new Set([activeSeason, ...seasons.map((item) => item.id), ...catalog.sessions.filter((session) => session.operational).map((session) => session.season)])]
    .filter(Boolean).sort((a, b) => b.localeCompare(a));
  const season = options.includes(pickedSeason) ? pickedSeason : activeSeason;
  const today = todayIso();
  const sessions = catalog.sessions.filter((session) => session.operational && session.season === season).sort((a, b) => {
    const pastA = (a.endDate || a.startDate) < today;
    const pastB = (b.endDate || b.startDate) < today;
    return Number(pastA) - Number(pastB) || (pastA ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate));
  });
  const stays = new Map(catalog.sejours.map((stay) => [stay.id, stay]));

  return (
    <div className="dash-page min-w-0 max-[768px]:pt-5">
      <header className="dash-page-header-row">
        <div className="dash-page-header">
          <h1>Séjours</h1>
          <p>Choisissez une session pour retrouver son équipe, ses inscrits et ses outils.</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-bold text-[#514361]">
          Saison
          <select className="hr-season-select" value={season} onChange={(event) => setPickedSeason(event.target.value)}>
            {options.map((key) => <option key={key} value={key}>{key}{archivedSeasons.has(key) ? " · archivée" : ""}</option>)}
          </select>
        </label>
      </header>

      {catalog.loading || seasonsLoading ? <Loader label="Chargement des séjours…" /> :
        !sessions.length ? <EmptyState title={"Aucun séjour pour la saison " + season} /> : (
          <ul className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {sessions.map((session) => {
              const stay = stays.get(session.sejourId);
              const location = typeof stay?.location === "string" ? stay.location : "";
              const picture = typeof stay?.heroImage === "string" ? stay.heroImage : "";
              const status = operationalSessionStatus(session, today, archivedSeasons.has(session.season));
              return (
                <li key={session.id} className="min-w-0">
                  <Link href={sessionDashboardHref(session.id)} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#e6dced] bg-white shadow-sm transition hover:border-[#c89fbc] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8336A]">
                    <div className="relative flex h-29 items-center bg-[#efe7f5]">
                      {picture && <img src={picture} alt="" className="size-full object-cover" loading="lazy" decoding="async" />}
                      {!picture && <FaCalendarAlt aria-hidden="true" className="ml-5 size-6 text-[#a87aa4]" />}
                      <Badge tone={status.tone} className="absolute top-3 right-3">{status.label}</Badge>
                    </div>
                    <div className="flex grow flex-col gap-3 p-4 sm:p-5">
                      <div>
                        <p className="text-xs font-bold tracking-wide text-[#9c2a59]">{session.week}</p>
                        <h2 className="mt-1 break-words text-lg font-bold leading-tight text-[#24173D]">{session.sejourName}</h2>
                      </div>
                      <p className="text-sm font-semibold text-[#514361]">{formatDateRange(session.startDate, session.endDate)}</p>
                      {location && <p className="flex items-start gap-2 text-sm text-[#6b5c7b]"><FaMapMarkerAlt className="mt-0.5 shrink-0" aria-hidden="true" />{location}</p>}
                      <p className="mt-auto flex items-center justify-between border-t border-[#eee6f3] pt-3 text-sm font-bold text-[#932351]">
                        Ouvrir le séjour <FaArrowRight aria-hidden="true" />
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
