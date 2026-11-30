import { after, NextResponse } from "next/server";
import { parseChatInput } from "@/src/lib/webChat";
import { appendChatMessage, CHAT_COOKIE, readVisitorChat, sendSiteAlert, siteAlertSettings, visitorChatRef, visitorSession } from "@/src/lib/serverWebChat";

export const maxDuration = 20;

function reply(request, payload, session, status = 200) {
  const response = NextResponse.json(payload, { status, headers: { "Cache-Control": "private, no-store" } });
  if (session.fresh) response.cookies.set(CHAT_COOKIE, session.token, {
    httpOnly: true, secure: request.nextUrl.protocol === "https:",
    sameSite: "lax", path: "/api/chat", maxAge: 30 * 24 * 60 * 60,
  });
  return response;
}

function failure(request, error, session) {
  if (!error.status) console.error("Erreur du chat ColoCrew", { code: error.code });
  return reply(request, { error: error.status ? error.message : "Le chat est temporairement indisponible." }, session, error.status || 503);
}

export async function GET(request) {
  const session = visitorSession(request);
  try {
    if (session.fresh) return reply(request, { messages: [] }, session);
    const cursor = Number(request.nextUrl.searchParams.get("after"));
    const afterSequence = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : 0;
    return reply(request, { messages: await readVisitorChat(visitorChatRef(session.token), afterSequence) }, session);
  } catch (error) {
    return failure(request, error, session);
  }
}

export async function POST(request) {
  const session = visitorSession(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return reply(request, { error: "Format de message invalide." }, session, 415);
  }
  const input = parseChatInput(await request.json().catch(() => null));
  if (!input) return reply(request, { error: "Écrivez un message de 1 à 2 000 caractères." }, session, 400);
  try {
    const thread = visitorChatRef(session.token);
    const ip = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    const alertSettings = siteAlertSettings();
    const result = await appendChatMessage(thread, input, { ip, alertSettings });
    if (result.shouldAlert) after(() => sendSiteAlert(thread, result.message.sequence, alertSettings));
    return reply(request, { message: result.message }, session);
  } catch (error) {
    return failure(request, error, session);
  }
}
