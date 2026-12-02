
"use client";

import Link from "next/link";
import { FaArrowRight, FaBus, FaCalendarAlt, FaUserFriends, FaWallet } from "react-icons/fa";
import { Badge, Card, EmptyState, Loader } from "@/src/components/espace/ui";
import { SessionProblem, shortDate, useSessionResource } from "@/src/components/session/SessionOperationsUi";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import { sessionDashboardHref } from "@/src/lib/dashboardSessions";
import SessionTeamAssignment from "./SessionTeamAssignment";

function SectionHeading({ title, Icon, href, action }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-bold text-[#24173D]">
        <Icon aria-hidden="true" className="size-4 text-[#9c2a59]" />{title}
      </h2>
      {href && <Link className="inline-flex items-center gap-2 text-sm font-bold text-[#9c2a59] hover:underline" href={href}>{action}<FaArrowRight aria-hidden="true" className="size-3" /></Link>}
    </div>
  );
}

function Enrollment({ enrollment, href }) {
  const { capacity, validated, remaining, pending, waitlist } = enrollment;
  return (
    <Card>
      <SectionHeading title="Inscriptions" Icon={FaUserFriends} href={href} action="Voir les inscrits" />
      <p className="mt-4 text-3xl font-bold text-[#24173D]">{validated}{capacity > 0 && <span className="text-lg text-[#6b5c7b]"> / {capacity}</span>}</p>
      <p className="mt-1 text-sm text-[#6b5c7b]">{validated === 1 ? "Enfant confirmé" : "Enfants confirmés"}</p>
      {capacity > 0 && (
        <>
          <progress aria-label="Remplissage du séjour" className="mt-3 h-2 w-full appearance-none overflow-hidden rounded-full bg-[#eee6f3] [&::-moz-progress-bar]:bg-[#B8336A] [&::-webkit-progress-bar]:bg-[#eee6f3] [&::-webkit-progress-value]:bg-[#B8336A]" max={capacity} value={Math.min(validated, capacity)} />
          <p className="mt-1 text-sm text-[#6b5c7b]">{remaining > 0 ? remaining + (remaining === 1 ? " place disponible" : " places disponibles") : "Capacité atteinte"}</p>
        </>
      )}
      {(pending > 0 || waitlist > 0) && (
        <p className="mt-3 flex flex-wrap gap-2">
          {pending > 0 && <Badge tone="warning">{pending} en cours</Badge>}
          {waitlist > 0 && <Badge tone="info">{waitlist} en liste d’attente</Badge>}
        </p>
      )}
    </Card>
  );
}

function TeamList({ team, preview }) {
  const people = preview ? team.slice(0, 4) : team;
  return team.length > 0 ? (
    <>
      <p className="mt-3 text-sm font-semibold text-[#6b5c7b]">{team.length} {team.length === 1 ? "personne affectée" : "personnes affectées"}</p>
      <ul className="mt-2 divide-y divide-[#eee6f3]">
        {people.map((person) => (
          <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span className="font-bold text-[#24173D]">{person.name}</span>
            <span className="text-[#6b5c7b]">{person.roles.join(" · ") || (person.direction ? "Direction" : "Équipe")}</span>
          </li>
        ))}
      </ul>
      {preview && team.length > people.length && <p className="mt-2 text-sm text-[#6b5c7b]">+ {team.length - people.length} dans l’équipe</p>}
    </>
  ) : <p className="mt-3 text-sm text-[#6b5c7b]">Aucune personne affectée.</p>;
}

function BudgetCard({ budget, href }) {
  return (
    <Card>
      <SectionHeading title="Budget" Icon={FaWallet} href={href} action="Ouvrir le budget" />
      {!budget.configured ? <p className="mt-3 text-sm text-[#6b5c7b]">Enveloppes à répartir.</p> : (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          {[
            ["Enveloppe direction", budget.amountCents],
            ["Reste disponible", budget.availableCents],
            ["Dépenses enregistrées", budget.spentCents],
            ["À régler par le siège", budget.officeCents],
          ].map(([label, amount]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[#6b5c7b]">{label}</dt>
              <dd className={"mt-1 text-base font-bold " + (amount < 0 ? "text-red-700" : "text-[#24173D]")}>{formatBudgetAmount(amount)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function sessionConvoyHref(sessionId, date, tripId = "") {
  const path = date ? "/dashboard/transport/" + encodeURIComponent(date) : "/dashboard/transport";
  const query = new URLSearchParams({ session: sessionId });
  if (tripId) query.set("trajet", tripId);
  return path + "?" + query;
}

function SessionConvoys({ session, convoys, archived }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {[
        { direction: "aller", title: "Aller", date: session.startDate },
        { direction: "retour", title: "Retour", date: session.endDate },
      ].map(({ direction, title, date }) => {
        const trips = convoys.filter((trip) => trip.direction === direction);
        return (
          <Card key={direction}>
            <SectionHeading title={title} Icon={FaBus} href={!archived && date ? sessionConvoyHref(session.id, date) : undefined} action="Gérer les trajets" />
            <p className="mt-2 text-sm text-[#6b5c7b]">{shortDate(date)}</p>
            {trips.length > 0 ? (
              <ul className="mt-2 divide-y divide-[#eee6f3]">
                {trips.map((trip) => (
                  <li key={trip.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-bold text-[#24173D]">{trip.name}</p>
                      {trip.date && trip.date !== date && <p className="text-[#6b5c7b]">{shortDate(trip.date)}</p>}
                    </div>
                    {!archived && <Link className="dash-btn" href={sessionConvoyHref(session.id, trip.date || date, trip.id)}>Ouvrir</Link>}
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-[#6b5c7b]">Aucun trajet rattaché.</p>}
          </Card>
        );
      })}
    </div>
  );
}

export default function SessionOverview({ session, tab, archived, visibleTabs, canSeeArchives }) {
  const { data, error, refresh } = useSessionResource("/api/dashboard/sessions/" + encodeURIComponent(session.id), 60000);
  const link = (key) => visibleTabs.some((entry) => entry.key === key) ? sessionDashboardHref(session.id, key) : undefined;
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du séjour…" />;
  const { enrollment, team, budget, convoys } = data;

  return (
    <div className="space-y-3">
      <SessionProblem error={error} retry={refresh} />
      {tab === "equipe" ? (
        <>
          <Card>
            <SectionHeading title="Équipe affectée" Icon={FaUserFriends} />
            <TeamList team={team || []} />
          </Card>
          {!archived && <SessionTeamAssignment sessionId={session.id} team={team || []} onAssigned={refresh} canManageBudget={Boolean(link("budget"))} />}
        </>
      ) : tab === "convoyages" ? (
        <SessionConvoys session={session} convoys={convoys || []} archived={archived} />
      ) : tab === "inscrits" ? (
        <>
          {enrollment && <Enrollment enrollment={enrollment} />}
          {canSeeArchives && <Link className="dash-btn" href="/dashboard/archives">Ouvrir les archives</Link>}
        </>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {enrollment && <Enrollment enrollment={enrollment} href={link("inscrits")} />}
          {team && (
            <Card>
              <SectionHeading title="Équipe affectée" Icon={FaUserFriends} href={link("equipe")} action="Voir l’équipe" />
              <TeamList team={team} preview />
            </Card>
          )}
          {budget && <BudgetCard budget={budget} href={link("budget")} />}
          {convoys && (
            <Card>
              <SectionHeading title="Convoyages" Icon={FaBus} href={link("convoyages")} action="Voir les trajets" />
              <p className="mt-3 text-sm font-semibold text-[#24173D]">
                {convoys.filter((trip) => trip.direction === "aller").length} à l’aller · {convoys.filter((trip) => trip.direction === "retour").length} au retour
              </p>
            </Card>
          )}
          {!enrollment && !team && !budget && !convoys && (link("deroule") ? (
            <Card><SectionHeading title="Déroulé du séjour" Icon={FaCalendarAlt} href={link("deroule")} action="Ouvrir le déroulé" /></Card>
          ) : <EmptyState title="Aucune donnée à afficher pour cette session" />)}
        </div>
      )}
    </div>
  );
}
