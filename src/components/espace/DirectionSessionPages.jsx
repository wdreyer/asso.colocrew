"use client";

import Link from "next/link";
import SessionBudget from "@/src/components/session/SessionBudget";
import SessionChildDocuments from "@/src/components/session/SessionChildDocuments";
import SessionTransport from "@/src/components/session/SessionTransport";
import { buttonSecondary, PageHeader } from "./ui";

/**
 * Pages de session de la direction, partagées par l'espace équipe et l'aperçu « vue direction » du
 * bureau : seule la requête envoyée aux API change (`espace=equipe` ou `apercu=direction`).
 */
export const DIRECTION_VIEWS = {
  budget: { api: "budget", title: "Budget du séjour", link: "Budget du séjour" },
  pieces: { api: "documents", title: "Pièces des enfants", link: "Pièces des enfants" },
  transport: { api: "transport", title: "Transport", link: "Enfants par ville" },
};

/** Liens vers le budget, les pièces et le transport, sous l'en-tête du déroulé. */
export function DirectionSessionLinks({ base }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-2" aria-label="Liens de la session">
      {Object.entries(DIRECTION_VIEWS).map(([key, view]) => <Link key={key} href={base + "/" + key} className={buttonSecondary}>{view.link}</Link>)}
    </nav>
  );
}

/** Budget, pièces des enfants ou transport de la session, tels que la direction les voit. */
export function DirectionSessionResource({ session, vue, base, query }) {
  const view = DIRECTION_VIEWS[vue];
  const endpoint = "/api/sessions/" + encodeURIComponent(session.id) + "/" + view.api + "?" + query;
  return (
    <>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Liens de la session">
        <Link href={base} className={buttonSecondary}>Retour au déroulé</Link>
        {Object.entries(DIRECTION_VIEWS).filter(([key]) => key !== vue).map(([key, other]) => <Link key={key} href={base + "/" + key} className={buttonSecondary}>{other.title}</Link>)}
      </nav>
      <PageHeader eyebrow={session.label} title={view.title}>{session.sejourName}</PageHeader>
      {vue === "budget" ? <SessionBudget key={endpoint} url={endpoint} />
        : vue === "transport" ? <SessionTransport key={endpoint} url={endpoint} />
        : <SessionChildDocuments key={endpoint} url={endpoint} />}
    </>
  );
}
