
"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { FaArrowLeft, FaCalendarAlt, FaEye, FaMapMarkerAlt } from "react-icons/fa";
import { Badge, EmptyState, Loader } from "@/src/components/espace/ui";
import { useAuth } from "@/src/contexts/AuthContext";
import { useSeasons } from "@/src/lib/seasons";
import { formatDateRange, useSessionCatalog } from "@/src/lib/sessions";
import {
  DIRECTION_PREVIEW_SECTIONS, SESSION_DASHBOARD_PATH, SESSION_DASHBOARD_TABS, directionPreviewHref, operationalSessionStatus, sessionDashboardHref,
} from "@/src/lib/dashboardSessions";
import { todayIso } from "@/src/components/espace/format";
import SessionOverview from "./SessionOverview";

const loading = () => <Loader />;
const DayPlans = dynamic(() => import("@/src/components/dashboard/DayPlans"), { loading });
const SessionBudget = dynamic(() => import("@/src/components/session/SessionBudget"), { loading });
const SessionChildren = dynamic(() => import("@/src/components/session/SessionChildren"), { loading });
const SessionTransport = dynamic(() => import("@/src/components/session/SessionTransport"), { loading });

export default function DashboardSessionHub({ sessionId, tab, initialEdit, prepareFor }) {
  const catalog = useSessionCatalog();
  const { archivedSeasons, loading: seasonsLoading } = useSeasons();
  const { isAdmin, sections } = useAuth();
  const session = catalog.byId.get(sessionId);
  if (catalog.loading || seasonsLoading) return <Loader label="Chargement du séjour…" />;
  if (!session) return <EmptyState title="Séjour introuvable"><Link href={SESSION_DASHBOARD_PATH} className="font-bold underline">Revenir aux séjours</Link></EmptyState>;

  const archived = !session.operational || archivedSeasons.has(session.season);
  const status = operationalSessionStatus(session, todayIso(), archived);
  const stay = catalog.sejours.find((entry) => entry.id === session.sejourId);
  const location = typeof stay?.location === "string" ? stay.location : "";
  const previewAllowed = isAdmin || DIRECTION_PREVIEW_SECTIONS.some((section) => sections.includes(section));
  const visible = SESSION_DASHBOARD_TABS.filter((item) => !item.section || isAdmin || sections.includes(item.section));
  const encoded = encodeURIComponent(sessionId);
  const endpoint = "/api/sessions/" + encoded + "/";
  const otherSessions = catalog.sessions.filter((item) => item.sejourId === session.sejourId && item.id !== sessionId);
  const directory = SESSION_DASHBOARD_PATH + "?saison=" + encodeURIComponent(session.season);

  return (
    <div className="dash-page min-w-0 max-[768px]:pt-5">
      <div className="space-y-3">
        <Link href={directory} aria-label="Retour aux séjours de la saison" className="inline-flex items-center gap-2 text-sm font-bold text-[#9c2a59] hover:underline">
          <FaArrowLeft aria-hidden="true" className="size-3" /> Tous les séjours
        </Link>
        <header className="rounded-2xl border border-[#e6dced] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold text-[#24173D] sm:text-3xl">{session.sejourName}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-[#514361]">
                <span className="flex items-center gap-2"><FaCalendarAlt aria-hidden="true" className="text-[#9c2a59]" /> {session.week} · {formatDateRange(session.startDate, session.endDate)}</span>
                {location && <span className="flex items-center gap-2"><FaMapMarkerAlt aria-hidden="true" className="text-[#9c2a59]" /> {location}</span>}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!archived && previewAllowed && (
                <Link href={directionPreviewHref(sessionId)} target="_blank" rel="noopener"
                  title="Ce que voit la direction de cette session dans son espace équipe, en lecture seule"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#e6dced] bg-white px-3 py-1.5 text-sm font-bold text-[#9c2a59] hover:border-[#ba84ab]">
                  <FaEye aria-hidden="true" className="size-3.5" /> Vue direction
                </Link>
              )}
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
          </div>
          {otherSessions.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#eee6f3] pt-3 text-sm">
              <span className="text-[#6b5c7b]">Autres sessions</span>
              {otherSessions.map((item) => (
                <Link key={item.id} href={sessionDashboardHref(item.id, tab)} className="rounded-lg bg-[#f7eff6] px-2.5 py-1.5 font-bold text-[#932351] hover:bg-[#f1deed]">
                  {item.week} · {formatDateRange(item.startDate, item.endDate)}
                </Link>
              ))}
            </div>
          )}
        </header>
        <nav className="flex min-w-0 flex-wrap gap-1.5" aria-label="Rubriques du séjour">
          {visible.map((item) => (
            <Link
              key={item.key}
              href={sessionDashboardHref(sessionId, item.key)}
              aria-current={tab === item.key ? "page" : undefined}
              className={"rounded-lg border px-3 py-2 text-sm font-bold transition " + (tab === item.key
                ? "border-[#9c2a59] bg-[#9c2a59] text-white"
                : "border-[#e6dced] bg-white text-[#514361] hover:border-[#ba84ab]")}
            >{item.label}</Link>
          ))}
        </nav>
      </div>

      <div className="min-w-0" key={sessionId + "/" + tab}>
        {tab === "deroule" ? <DayPlans sessionId={sessionId} readOnly={archived} /> :
          tab === "budget" ? (
            <SessionBudget key={String(initialEdit) + "/" + prepareFor} url={endpoint + "budget?espace=bureau"} initialEdit={initialEdit} prepareFor={prepareFor} />
          ) : tab === "enfants" ? <SessionChildren url={endpoint + "documents?espace=bureau"} startDate={session.startDate} /> :
          tab === "transport" ? <SessionTransport url={endpoint + "transport?espace=bureau"} /> :
          <SessionOverview session={session} tab={tab} archived={archived} visibleTabs={visible} />}
      </div>
    </div>
  );
}
