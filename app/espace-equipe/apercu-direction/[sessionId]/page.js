"use client";

import DayPlanViewer from "@/src/components/espace/DayPlanViewer";
import { useDirectionPreview } from "@/src/components/espace/DirectionPreview";
import { DirectionSessionLinks } from "@/src/components/espace/DirectionSessionPages";
import { PageHeader } from "@/src/components/espace/ui";
import { formatDateRange } from "@/src/lib/sessions";

/** Page « Mes séjours › session » de la direction, vue depuis le dashboard. */
export default function DirectionPreviewHome() {
  const { session, base } = useDirectionPreview();
  // Contrat fictif de la direction : les champs que lit le déroulé (session, dates, code et semaine).
  const contract = {
    id: session.id, sessionId: session.id, season: session.season,
    stayCode: session.sejourCode, week: session.week, sessionStart: session.startDate, sessionEnd: session.endDate,
  };
  return (
    <>
      <PageHeader eyebrow={[session.sejourCode, session.week].filter(Boolean).join(" · ") + " · saison " + session.season} title={session.sejourName}>
        {formatDateRange(session.startDate, session.endDate)} · Direction
      </PageHeader>
      <DirectionSessionLinks base={base} />
      <DayPlanViewer contract={contract} memberId="" />
    </>
  );
}
