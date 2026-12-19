
import DashboardSessionDirectory from "@/src/components/dashboard/SessionDirectory";

export default function ChildDocumentSessionsPage() {
  return <DashboardSessionDirectory title="Enfants des séjours" description="Choisissez la session pour retrouver la liste des enfants, leurs informations et leurs pièces." href="/dashboard/pieces-enfants" />;
}
