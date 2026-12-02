
import OperationalSessionDirectory from "@/src/components/dashboard/OperationalSessionDirectory";

export default async function DashboardSessionsPage({ searchParams }) {
  const { saison } = await searchParams;
  return <OperationalSessionDirectory initialSeason={typeof saison === "string" ? saison : ""} />;
}
