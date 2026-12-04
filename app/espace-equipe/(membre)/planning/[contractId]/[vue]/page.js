
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useStaffData } from "@/src/components/espace/StaffDataContext";
import { buttonSecondary, EmptyState, Loader, PageHeader } from "@/src/components/espace/ui";
import SessionBudget from "@/src/components/session/SessionBudget";
import SessionChildDocuments from "@/src/components/session/SessionChildDocuments";
import { directionSession } from "@/src/lib/sessionOperations";

export default function TeamOperationsPage() {
  const { contractId, vue } = useParams();
  const { catalog, contracts, archivedSeasons, loading } = useStaffData();
  if (loading) return <Loader />;
  const contract = contracts.find((item) => item.id === contractId);
  const session = directionSession(contract, catalog.sessions);
  const budget = vue === "budget";
  const back = "/espace-equipe/planning/" + encodeURIComponent(contractId);
  if (!session?.operational || archivedSeasons.has(session.season) || (!budget && vue !== "pieces")) {
    return <EmptyState title="Accès réservé à la direction de la session"><Link href={back} className="font-bold underline">Revenir au séjour</Link></EmptyState>;
  }
  const endpoint = "/api/sessions/" + encodeURIComponent(session.id) + "/" + (budget ? "budget" : "documents") + "?espace=equipe";
  return (
    <>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Liens de la session">
        <Link href={back} className={buttonSecondary}>Retour au déroulé</Link>
        <Link href={back + (budget ? "/pieces" : "/budget")} className={buttonSecondary}>{budget ? "Pièces des enfants" : "Budget du séjour"}</Link>
      </nav>
      <PageHeader eyebrow={session.label} title={budget ? "Budget du séjour" : "Pièces des enfants"}>{session.sejourName}</PageHeader>
      {budget ? <SessionBudget key={endpoint} url={endpoint} /> : <SessionChildDocuments key={endpoint} url={endpoint} />}
    </>
  );
}
