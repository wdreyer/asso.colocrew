"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useStaffData } from "@/src/components/espace/StaffDataContext";
import { DIRECTION_VIEWS, DirectionSessionResource } from "@/src/components/espace/DirectionSessionPages";
import { EmptyState, Loader } from "@/src/components/espace/ui";
import { directionSession } from "@/src/lib/sessionOperations";

export default function TeamOperationsPage() {
  const { contractId, vue } = useParams();
  const { catalog, contracts, archivedSeasons, loading } = useStaffData();
  if (loading) return <Loader />;
  const contract = contracts.find((item) => item.id === contractId);
  const session = directionSession(contract, catalog.sessions);
  const back = "/espace-equipe/planning/" + encodeURIComponent(contractId);
  if (!session?.operational || archivedSeasons.has(session.season) || !DIRECTION_VIEWS[vue]) {
    return <EmptyState title="Accès réservé à la direction de la session"><Link href={back} className="font-bold underline">Revenir au séjour</Link></EmptyState>;
  }
  return <DirectionSessionResource session={session} vue={vue} base={back} query="espace=equipe" />;
}
