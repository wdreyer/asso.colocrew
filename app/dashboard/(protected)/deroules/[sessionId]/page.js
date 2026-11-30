"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import DayPlans from "@/src/components/dashboard/DayPlans";
import { useAuth } from "@/src/contexts/AuthContext";
import { canOpenDashboardPath } from "@/src/lib/dashboardAccess";
import { useSeasons, seasonOfDate } from "@/src/lib/seasons";
import { parseSessionId } from "@/src/lib/sessions";

export default function DashboardSessionDayPlansPage() {
  const { sessionId } = useParams();
  const { sejourId, startDate } = parseSessionId(sessionId);
  const { archivedSeasons } = useSeasons();
  const { isAdmin, sections } = useAuth();
  const staffHref = "/dashboard/rh/affectations";
  const salesHref = `/dashboard/sejours/${encodeURIComponent(sejourId)}`;

  return (
    <div className="dash-page hr-dayplans-page">
      <nav className="dash-row-actions" aria-label="Liens de la session">
        <Link className="dash-btn" href="/dashboard/deroules">Toutes les sessions</Link>
        {startDate && !archivedSeasons.has(seasonOfDate(startDate)) && canOpenDashboardPath(staffHref, isAdmin, sections) && (
          <Link className="dash-btn" href={`${staffHref}?session=${encodeURIComponent(sessionId)}`}>Affectations de cette session</Link>
        )}
        {sejourId && canOpenDashboardPath(salesHref, isAdmin, sections) && (
          <Link className="dash-btn" href={salesHref}>Fiche du séjour en vente</Link>
        )}
      </nav>
      <DayPlans sessionId={sessionId} />
    </div>
  );
}
