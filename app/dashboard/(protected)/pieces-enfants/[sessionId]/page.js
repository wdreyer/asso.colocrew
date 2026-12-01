
import SessionOperationsPage from "@/src/components/dashboard/SessionOperationsPage";

export default async function ChildDocumentSessionPage({ params }) {
  const { sessionId } = await params;
  return <SessionOperationsPage sessionId={sessionId} view="documents" />;
}
