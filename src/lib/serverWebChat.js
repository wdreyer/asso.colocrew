import { createHash, randomBytes } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/src/lib/serverFirebase";
import { CHAT_LIMITS, CHAT_PAGE_SIZE, CHAT_THREADS } from "@/src/lib/webChat";

export const CHAT_COOKIE = "cc_webchat";
const WINDOW_MS = 10 * 60_000;
const MAX_VISITOR_MESSAGES = 40;
const MAX_VISITOR_THREADS = 6;

export function chatError(message, status) {
  return Object.assign(new Error(message), { status });
}

const digest = (value) => createHash("sha256").update(value).digest("hex");

export function visitorSession(request) {
  const previous = request.cookies.get(CHAT_COOKIE)?.value;
  return /^[a-f0-9]{64}$/.test(previous || "")
    ? { token: previous, fresh: false }
    : { token: randomBytes(32).toString("hex"), fresh: true };
}

export function visitorChatRef(token) {
  return adminDb().collection(CHAT_THREADS).doc(digest(token));
}

export function siteAlertSettings() {
  const version = process.env.WHATSAPP_WEBCHAT_GRAPH_VERSION;
  const phoneId = process.env.WHATSAPP_WEBCHAT_PHONE_ID;
  const token = process.env.WHATSAPP_WEBCHAT_ACCESS_TOKEN?.trim();
  const recipient = process.env.WHATSAPP_WEBCHAT_RECIPIENT;
  const template = process.env.WHATSAPP_WEBCHAT_TEMPLATE;
  if (!/^v\d+\.\d+$/.test(version || "") || !/^\d+$/.test(phoneId || "")
    || !/^\d{8,15}$/.test(recipient || "") || !/^[a-z0-9_]+$/.test(template || "") || !token) return null;
  return { version, phoneId, token, recipient, template, language: process.env.WHATSAPP_WEBCHAT_LANGUAGE || "fr" };
}

function publicMessage(data) {
  return { sequence: data.sequence, side: data.side, text: data.text, createdAt: data.createdAt.toMillis() };
}

export async function readVisitorChat(thread, after) {
  let query = thread.collection("messages").orderBy("sequence", after ? "asc" : "desc");
  if (after) query = query.startAfter(after);
  const entries = (await query.limit(CHAT_PAGE_SIZE).get()).docs.map((entry) => publicMessage(entry.data()));
  return after ? entries : entries.reverse();
}

export async function appendChatMessage(thread, input, { actor, ip, alertSettings = null } = {}) {
  const db = adminDb();
  const visitor = !actor;
  const messageRef = thread.collection("messages").doc((visitor ? "guest-" : "team-") + input.key);
  return db.runTransaction(async (transaction) => {
    const [existing, previous] = await Promise.all([transaction.get(thread), transaction.get(messageRef)]);
    if (previous.exists) return { message: publicMessage(previous.data()), shouldAlert: false };
    if (!visitor && !existing.exists) throw chatError("Conversation introuvable.", 404);

    const now = Timestamp.now();
    const time = now.toMillis();
    const rateRef = visitor ? db.collection(CHAT_LIMITS).doc("visitor-" + digest(ip || "unknown")) : null;
    const rate = rateRef ? await transaction.get(rateRef) : null;
    const window = Math.floor(time / WINDOW_MS);
    const rateData = rate?.get("window") === window ? rate.data() : {};
    const messageCount = rateData.messages || 0;
    const threadCount = rateData.threads || 0;
    if (visitor && (messageCount >= MAX_VISITOR_MESSAGES || (!existing.exists && threadCount >= MAX_VISITOR_THREADS))) {
      throw chatError("Trop de messages envoyés. Réessayez dans quelques minutes.", 429);
    }

    const newRequest = visitor && (!existing.exists || existing.get("awaitingReply") === false);
    const alertsRef = newRequest && alertSettings ? db.collection(CHAT_LIMITS).doc("whatsapp-alerts") : null;
    const alerts = alertsRef ? await transaction.get(alertsRef) : null;
    const day = Math.floor(time / 86_400_000);
    const dailyCount = alerts?.get("day") === day ? alerts.get("count") : 0;
    const shouldAlert = Boolean(alertsRef && dailyCount < 30);

    const sequence = (existing.get("lastSequence") || 0) + 1;
    const message = { sequence, side: visitor ? "visitor" : "team", text: input.text, createdAt: now };
    transaction.create(messageRef, {
      ...message,
      ...(actor ? { authorUid: actor.uid, authorName: actor.name || actor.email || "Équipe ColoCrew" } : {}),
    });
    transaction.set(thread, {
      ...(!existing.exists ? { createdAt: now } : {}),
      updatedAt: now,
      lastSequence: sequence,
      preview: input.text.slice(0, 140),
      awaitingReply: visitor,
      ...(newRequest ? {
        lastAlertSequence: sequence,
        alertStatus: shouldAlert ? "pending" : alertSettings ? "limit" : "unconfigured",
      } : {}),
    }, { merge: true });
    if (rateRef) transaction.set(rateRef, { window, messages: messageCount + 1, threads: threadCount + Number(!existing.exists) });
    if (shouldAlert) transaction.set(alertsRef, { day, count: dailyCount + 1 });
    return { message: publicMessage(message), shouldAlert };
  });
}

export async function sendSiteAlert(thread, sequence, settings) {
  let status = "failed";
  try {
    const response = await fetch("https://graph.facebook.com/" + settings.version + "/" + settings.phoneId + "/messages", {
      method: "POST",
      headers: { "Authorization": "Bearer " + settings.token, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: settings.recipient, type: "template",
        template: { name: settings.template, language: { code: settings.language } },
      }),
      signal: AbortSignal.timeout(6500),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.messages?.[0]?.id) status = "accepted";
    else console.error("Alerte WhatsApp du chat refusée", { status: response.status, code: result.error?.code });
  } catch {
    console.error("Alerte WhatsApp du chat indisponible");
  }
  await adminDb().runTransaction(async (transaction) => {
    const latest = await transaction.get(thread);
    if (latest.get("lastAlertSequence") === sequence && latest.get("alertStatus") === "pending") {
      transaction.update(thread, { alertStatus: status });
    }
  }).catch(() => console.error("Mise à jour du statut de l’alerte WhatsApp impossible"));
}
