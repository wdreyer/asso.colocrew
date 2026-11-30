import { adminDb } from "@/src/lib/serverFirebase";
import { adminErrorResponse, withDashboardAccess } from "@/src/lib/serverAdminAuth";
import { appendChatMessage, chatError } from "@/src/lib/serverWebChat";
import { CHAT_THREADS, parseChatInput } from "@/src/lib/webChat";

export const POST = withDashboardAccess(["webchat"], async (request, { params }, actor) => {
  try {
    const { threadId } = await params;
    if (!/^[a-f0-9]{64}$/.test(threadId)) throw chatError("Conversation introuvable.", 404);
    const input = parseChatInput(await request.json().catch(() => null));
    if (!input) throw chatError("Écrivez un message de 1 à 2 000 caractères.", 400);
    const result = await appendChatMessage(adminDb().collection(CHAT_THREADS).doc(threadId), input, { actor });
    return Response.json({ message: result.message }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return adminErrorResponse(error);
  }
});
