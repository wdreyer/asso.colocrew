import Transport from "@/src/components/dashboard/Transport";

export default async function DashboardTransportDatePage({ params, searchParams }) {
  const { date } = await params;
  const { trajet, session } = await searchParams;
  return <Transport focusDate={date} focusTransportId={typeof trajet === "string" ? trajet : ""} returnSessionId={typeof session === "string" ? session : ""} />;
}
