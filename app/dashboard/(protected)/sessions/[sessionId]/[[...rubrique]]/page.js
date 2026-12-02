
import { notFound } from "next/navigation";
import DashboardSessionHub from "@/src/components/dashboard/DashboardSessionHub";
import { SESSION_DASHBOARD_TABS } from "@/src/lib/dashboardSessions";

export default async function DashboardSessionPage({ params, searchParams }) {
  const { sessionId, rubrique } = await params;
  const { repartir, direction } = await searchParams;
  const tab = rubrique?.[0] || "";
  if (rubrique?.length > 1 || !SESSION_DASHBOARD_TABS.some((item) => item.key === tab)) notFound();
  return <DashboardSessionHub sessionId={sessionId} tab={tab} initialEdit={repartir === "1"} prepareFor={typeof direction === "string" ? direction : ""} />;
}
