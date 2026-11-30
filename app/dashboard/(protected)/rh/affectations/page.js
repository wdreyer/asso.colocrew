import HumanResources from "@/src/components/dashboard/HumanResources";

export default async function DashboardStaffAssignmentsPage({ searchParams }) {
  const { session } = await searchParams;
  return <HumanResources view="affectations" initialSession={typeof session === "string" ? session : ""} />;
}
