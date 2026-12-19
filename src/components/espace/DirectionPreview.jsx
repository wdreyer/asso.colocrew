"use client";

import { createContext, useContext } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/src/contexts/AuthContext";
import { DIRECTION_PREVIEW_SECTIONS, directionPreviewHref, sessionDashboardHref } from "@/src/lib/dashboardSessions";
import { useSeasons } from "@/src/lib/seasons";
import { useSessionCatalog } from "@/src/lib/sessions";
import { directionSessionTabs } from "./DirectionSessionPages";
import EspaceShell from "./EspaceShell";
import EspaceTopBar from "./EspaceTopBar";
import { EmptyState, Loader } from "./ui";

/**
 * Aperçu « vue direction » d'une session, ouvert depuis le dashboard : le bureau voit l'espace équipe
 * de la direction (déroulé, budget, pièces, transport) tel quel, en lecture seule. Les API reçoivent
 * `apercu=direction` et répondent comme à la direction de la session.
 */

const DirectionPreviewContext = createContext(null);

export function useDirectionPreview() {
  return useContext(DirectionPreviewContext);
}

function Screen({ children }) {
  return (
    <main className="min-h-screen bg-[#f8f2fb] pb-16 text-[#24173D]">
      <EspaceTopBar homeHref="/dashboard" title="Vue direction" />
      <div className="mx-auto max-w-3xl px-4 pt-8">{children}</div>
    </main>
  );
}

function PreviewGate({ children }) {
  const { sessionId } = useParams();
  const { currentUser, isAdmin, sections, loading } = useAuth();
  const catalog = useSessionCatalog();
  const { archivedSeasons, loading: seasonsLoading } = useSeasons();
  if (loading || (currentUser && (catalog.loading || seasonsLoading))) return <Screen><Loader label="Chargement de l’aperçu…" /></Screen>;
  if (!currentUser) {
    return <Screen><EmptyState title="Connectez-vous au dashboard"><Link href="/dashboard/login" className="font-bold underline">Se connecter</Link></EmptyState></Screen>;
  }
  if (!isAdmin && !DIRECTION_PREVIEW_SECTIONS.some((section) => sections.includes(section))) {
    return <Screen><EmptyState title="Aperçu réservé au bureau">Votre compte ne dispose pas de cet accès.</EmptyState></Screen>;
  }
  const session = catalog.byId.get(sessionId);
  const back = session ? sessionDashboardHref(session.id) : "/dashboard/sessions";
  // Même règle que l'espace équipe : la direction n'a accès qu'aux sessions opérationnelles non archivées.
  if (!session?.operational || archivedSeasons.has(session.season)) {
    return (
      <Screen>
        <EmptyState title={session ? "La direction n’a pas accès à cette session" : "Session introuvable"}>
          {session && "Elle n’est pas en préparation opérationnelle ou sa saison est archivée. "}
          <Link href={back} className="font-bold underline">Retour au dashboard</Link>
        </EmptyState>
      </Screen>
    );
  }
  const base = directionPreviewHref(session.id);
  return (
    <DirectionPreviewContext.Provider value={{ session, base }}>
      <EspaceShell preview={{ label: session.label, backHref: back, homeHref: base, tabs: directionSessionTabs(base) }}>{children}</EspaceShell>
    </DirectionPreviewContext.Provider>
  );
}

export function DirectionPreviewLayout({ children }) {
  return <AuthProvider><PreviewGate>{children}</PreviewGate></AuthProvider>;
}
