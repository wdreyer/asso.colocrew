
import SessionOperationsPage from "@/src/components/dashboard/SessionOperationsPage";

export default async function BudgetSessionPage({ params, searchParams }) {
  const { sessionId } = await params;
  const { repartir, direction } = await searchParams;
  return <SessionOperationsPage sessionId={sessionId} view="budget" initialEdit={repartir === "1"} prepareFor={typeof direction === "string" ? direction : ""} />;
}
