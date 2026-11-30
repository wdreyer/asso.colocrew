import { redirect } from "next/navigation";

export default async function DashboardLegacySessionDayPlansPage({ params }) {
  const { sessionId } = await params;
  redirect(`/dashboard/deroules/${encodeURIComponent(sessionId)}`);
}
