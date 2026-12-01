
import SessionOperationsPage from "@/src/components/dashboard/SessionOperationsPage";

export default async function BudgetSessionPage({ params }) {
  const { sessionId } = await params;
  return <SessionOperationsPage sessionId={sessionId} view="budget" />;
}
