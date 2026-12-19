"use client";

import Link from "next/link";
import SessionBudget from "@/src/components/session/SessionBudget";
import SessionChildren from "@/src/components/session/SessionChildren";
import SessionTransport from "@/src/components/session/SessionTransport";
import { ICONS } from "./EspaceShell";
import { buttonSecondary, PageHeader } from "./ui";

/**
 * Pages de session de la direction, partagées par l'espace équipe et l'aperçu « vue direction » du
 * bureau : seule la requête envoyée aux API change (`espace=equipe` ou `apercu=direction`).
 */
export const DIRECTION_VIEWS = {
  enfants: { api: "documents", title: "Liste des enfants", link: "Liste des enfants", tab: "Enfants", icon: ICONS.people },
  budget: { api: "budget", title: "Budget du séjour", link: "Budget du séjour", tab: "Budget", icon: ICONS.wallet },
  transport: { api: "transport", title: "Transport", link: "Enfants par ville", tab: "Transport", icon: ICONS.bus },
};

/** Onglets de l'aperçu : le déroulé puis chaque page de la session. */
export function directionSessionTabs(base) {
  return [
    { href: base, label: "Déroulé", icon: ICONS.calendar, exact: true },
    ...Object.entries(DIRECTION_VIEWS).map(([key, view]) => ({ href: base + "/" + key, label: view.tab, icon: view.icon })),
  ];
}

/** Liens vers les enfants, le budget et le transport, sous l'en-tête du déroulé. */
export function DirectionSessionLinks({ base }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-2" aria-label="Liens de la session">
      {Object.entries(DIRECTION_VIEWS).map(([key, view]) => <Link key={key} href={base + "/" + key} className={buttonSecondary}>{view.link}</Link>)}
    </nav>
  );
}

/** Enfants, budget ou transport de la session, tels que la direction les voit. */
export function DirectionSessionResource({ session, vue, base, query, nav = true }) {
  const view = DIRECTION_VIEWS[vue];
  const endpoint = "/api/sessions/" + encodeURIComponent(session.id) + "/" + view.api + "?" + query;
  return (
    <>
      {nav && (
        <nav className="mb-4 flex flex-wrap gap-2" aria-label="Liens de la session">
          <Link href={base} className={buttonSecondary}>Retour au déroulé</Link>
          {Object.entries(DIRECTION_VIEWS).filter(([key]) => key !== vue).map(([key, other]) => <Link key={key} href={base + "/" + key} className={buttonSecondary}>{other.title}</Link>)}
        </nav>
      )}
      <PageHeader eyebrow={session.label} title={view.title}>{session.sejourName}</PageHeader>
      {vue === "budget" ? <SessionBudget key={endpoint} url={endpoint} />
        : vue === "transport" ? <SessionTransport key={endpoint} url={endpoint} />
        : <SessionChildren key={endpoint} url={endpoint} startDate={session.startDate} />}
    </>
  );
}
