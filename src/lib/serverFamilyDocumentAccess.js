
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { acceptsFamilyDocuments } from "@/src/lib/serverChildDocuments";
import { adminDb } from "@/src/lib/serverFirebase";
import { privateSessionHeaders, sessionError, sessionJson } from "@/src/lib/serverSessionAccess";

const COOKIE = "cc_family_documents";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MINUTE = 60 * 1000;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const accessRef = (entry) => entry.ref.collection("document_access").doc("family");

export function documentAccessEmail(booking) {
  const email = String(booking?.legal?.email || "").trim().toLowerCase();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : "";
}

export async function hasFamilyDocumentAccess(request, entry) {
  const value = request.headers.get("cookie")?.match(/(?:^|;\s*)cc_family_documents=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!value) return false;
  const booking = entry.data();
  const email = documentAccessEmail(booking);
  if (!email) return false;
  const state = (await accessRef(entry).get()).data();
  const key = hash(value + "|" + booking.tokenUnique + "|" + email);
  return Boolean(state?.grants?.some((grant) => grant.key === key && grant.expiresAt > Date.now()));
}

async function sendCode(entry, token) {
  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const now = Date.now();
  const ref = accessRef(entry);
  const email = await adminDb().runTransaction(async (transaction) => {
    const [fresh, saved] = await transaction.getAll(entry.ref, ref);
    const booking = fresh.data();
    const recipient = documentAccessEmail(booking);
    if (!acceptsFamilyDocuments(booking) || booking.tokenUnique !== token || !recipient) {
      throw sessionError("Contactez ColoCrew pour vérifier l’adresse e-mail de votre dossier.", 409);
    }
    const state = saved.data() || {};
    const sends = (state.sends || []).filter((time) => time > now - 60 * MINUTE);
    if (sends.length >= 5 || sends.some((time) => time > now - MINUTE)) {
      throw sessionError("Un code a déjà été demandé. Patientez avant d’en demander un autre.", 429);
    }
    transaction.set(ref, {
      sends: [...sends, now],
      challenge: { digest: hash(salt + code), salt, recipient, tokenKey: hash(token), expiresAt: now + 10 * MINUTE, attempts: 0 },
    }, { merge: true });
    return recipient;
  });

  const transporter = nodemailer.createTransport({
    host: "smtp-relay.sendinblue.com", port: 587, secure: false, requireTLS: true,
    auth: { user: process.env.NEXT_USER_MAIL, pass: process.env.NEXT_USER_PASSWORD },
  });
  await transporter.sendMail({
    from: "ColoCrew <info@colocrew.com>",
    to: email,
    subject: "Votre code pour les pièces du dossier ColoCrew",
    text: "Votre code ColoCrew est " + code + ". Saisissez-le dans votre dossier pour accéder aux pièces du séjour. Il expire dans 10 minutes.",
  });
  return sessionJson({ sent: true });
}

async function verifyCode(entry, token, code) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) throw sessionError("Saisissez les six chiffres reçus par e-mail.", 400);
  const value = randomBytes(32).toString("hex");
  const now = Date.now();
  const ref = accessRef(entry);
  const result = await adminDb().runTransaction(async (transaction) => {
    const [fresh, saved] = await transaction.getAll(entry.ref, ref);
    const booking = fresh.data();
    const email = documentAccessEmail(booking);
    const state = saved.data();
    const challenge = state?.challenge;
    if (!acceptsFamilyDocuments(booking) || booking.tokenUnique !== token || !email || !challenge
        || challenge.recipient !== email || challenge.tokenKey !== hash(token) || challenge.expiresAt <= now || challenge.attempts >= 5) return "expired";
    const matches = timingSafeEqual(Buffer.from(hash(challenge.salt + code), "hex"), Buffer.from(challenge.digest, "hex"));
    if (!matches) {
      transaction.update(ref, { "challenge.attempts": challenge.attempts + 1 });
      return "invalid";
    }
    const grants = (state.grants || []).filter((grant) => grant.expiresAt > now).slice(-4);
    transaction.update(ref, {
      challenge: null,
      grants: [...grants, { key: hash(value + "|" + token + "|" + email), expiresAt: now + SESSION_SECONDS * 1000 }],
    });
    return "verified";
  });
  if (result === "expired") throw sessionError("Ce code a expiré. Demandez un nouveau code.", 409);
  if (result === "invalid") throw sessionError("Ce code est incorrect.", 400);

  const cookie = COOKIE + "=" + value + "; Path=/api/reservation/" + encodeURIComponent(token) + "/documents"
    + "; Max-Age=" + SESSION_SECONDS + "; HttpOnly; SameSite=Strict" + (process.env.NODE_ENV === "production" ? "; Secure" : "");
  return Response.json({ verified: true }, { headers: { ...privateSessionHeaders, "Set-Cookie": cookie } });
}

export async function verifyFamilyDocumentAction(request, entry, token) {
  const body = await request.json().catch(() => null);
  if (body?.action === "send-code") return sendCode(entry, token);
  if (body?.action === "verify-code") return verifyCode(entry, token, body.code);
  throw sessionError("Demande non valide.", 400);
}
