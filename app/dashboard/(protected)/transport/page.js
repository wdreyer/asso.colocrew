import Transport from "@/src/components/dashboard/Transport";

export default async function DashboardTransportPage({ searchParams }) {
  const { trajet, session } = await searchParams;
  return <Transport focusTransportId={typeof trajet === "string" ? trajet : ""} returnSessionId={typeof session === "string" ? session : ""} />;
}
