
"use client";

import Link from "next/link";
import { useSessionCatalog } from "@/src/lib/sessions";
import SessionBudget from "@/src/components/session/SessionBudget";
import SessionChildDocuments from "@/src/components/session/SessionChildDocuments";
import { CHILD_DOCUMENT_ACCESS, SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";
import { sessionDashboardHref } from "@/src/lib/dashboardSessions";
import { canOpenDashboardPath } from "@/src/lib/dashboardAccess";
import { useAuth } from "@/src/contexts/AuthContext";

export default function SessionOperationsPage({ sessionId, view, initialEdit, prepareFor }) {
  const catalog = useSessionCatalog();
  const { isAdmin, sections } = useAuth();
  const session = catalog.byId.get(sessionId);
  const budget = view === "budget";
  const title = budget ? "Budget du séjour" : "Pièces des enfants";
  const base = budget ? "/dashboard/budgets-sejour" : "/dashboard/pieces-enfants";
  if (catalog.loading) return <p className="dash-muted">Chargement de la session…</p>;
  if (!session) return <p className="dash-muted">Session introuvable dans le catalogue.</p>;
  const key = encodeURIComponent(sessionId);
  const otherHref = (budget ? "/dashboard/pieces-enfants/" : "/dashboard/budgets-sejour/") + key;
  const otherSection = budget ? CHILD_DOCUMENT_ACCESS : SESSION_BUDGET_ACCESS;
  const planning = "/dashboard/deroules/" + key;
  const endpoint = "/api/sessions/" + key + "/" + (budget ? "budget" : "documents") + "?espace=bureau";
  return (
    <div className="dash-page space-y-4">
      <nav className="dash-row-actions" aria-label="Liens de la session">
        <Link className="dash-btn" href={sessionDashboardHref(sessionId)}>Fiche du séjour</Link>
        <Link className="dash-btn" href={base}>Toutes les sessions</Link>
        {canOpenDashboardPath(planning, isAdmin, sections) && <Link className="dash-btn" href={planning}>Déroulé</Link>}
        {(isAdmin || sections.includes(otherSection)) && <Link className="dash-btn" href={otherHref}>{budget ? "Pièces des enfants" : "Budget du séjour"}</Link>}
      </nav>
      <header className="dash-page-header">
        <h1>{title}</h1>
        <p>{session.sejourName} · {session.label}</p>
      </header>
      {budget ? <SessionBudget key={endpoint + "/" + (prepareFor || "")} url={endpoint} initialEdit={initialEdit} prepareFor={prepareFor} /> : <SessionChildDocuments key={endpoint} url={endpoint} />}
    </div>
  );
}
