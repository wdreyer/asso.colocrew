import { createHash, randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { CAF_EMAIL_TEXT, cafFieldsNeeded } from "@/src/lib/reservationQuote";
import { normalizeReservationStatus } from "@/src/lib/reservations";

const CAF_LIFETIME = 30 * 24 * 60 * 60 * 1000;
const hash = (token) => createHash("sha256").update(token).digest("hex");
const normalizedEmail = (email) => String(email || "").trim().toLowerCase();

export function cafEmailBlock(url) {
  const button = "Compléter mes informations CAF";
  return '<div style="border:1px solid #cfe8dc;border-radius:10px;padding:14px;margin:12px 0;background:#f4fbf7;">'
    + '<h2 style="margin:0 0 6px;font-size:15px;color:#166534;">Aide CAF</h2>'
    + '<p style="font-size:14px;line-height:1.55;margin:0 0 10px;">' + CAF_EMAIL_TEXT + '</p>'
    + (url ? '<a style="color:#166534;font-weight:bold;" href="' + url + '">' + button + '</a>'
      : '<strong style="color:#166534;">' + button + '</strong>') + '</div>';
}

export function prepareCafRequest(db, transaction, reservation, recipient) {
  const data = reservation.data();
  const status = normalizeReservationStatus(data.status);
  const fields = cafFieldsNeeded(data.legal);
  if (data.archived || !["pending", "waitlist"].includes(status) || (!fields.qf && !fields.number)
    || normalizedEmail(recipient) !== normalizedEmail(data.legal?.email || data.email)) {
    throw Object.assign(new Error("La demande CAF doit être envoyée à l’adresse de la famille et porter sur des informations manquantes."), { status: 409 });
  }
  const token = randomBytes(32).toString("base64url");
  transaction.create(db.collection("reservation_caf_requests").doc(hash(token)), {
    reservationId: reservation.id,
    fields,
    recipient: normalizedEmail(recipient),
    expiresAt: Date.now() + CAF_LIFETIME,
    submittedAt: null,
  });
  return token;
}

export async function handleCafRequest(body) {
  if (typeof body?.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token)) return null;
  const db = adminDb();
  const request = db.collection("reservation_caf_requests").doc(hash(body.token));
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(request);
    if (!snapshot.exists || snapshot.get("expiresAt") <= Date.now()) return null;
    if (snapshot.get("submittedAt")) return { complete: true };
    const booking = db.collection(COLLECTIONS.RESERVATIONS).doc(snapshot.get("reservationId"));
    const data = (await transaction.get(booking)).data();
    const status = normalizeReservationStatus(data?.status);
    if (!data || data.archived || !["pending", "waitlist", "validated"].includes(status)
      || snapshot.get("recipient") !== normalizedEmail(data.legal?.email || data.email)) return null;

    const missing = cafFieldsNeeded(data.legal);
    const fields = {
      qf: Boolean(snapshot.get("fields.qf") && missing.qf),
      number: Boolean(snapshot.get("fields.number") && missing.number),
    };
    if (!fields.qf && !fields.number) return { complete: true };
    if (body.submit !== true) return { fields };

    const qf = String(body.qf ?? "").trim().replace(",", ".");
    const number = typeof body.number === "string" ? body.number.trim().replace(/\s/g, "") : "";
    if ((fields.qf && !/^\d{1,6}(?:\.\d{1,2})?$/.test(qf))
      || (fields.number && !/^\d{5,8}$/.test(number))) {
      return { invalid: true, fields };
    }

    transaction.update(booking, {
      ...(fields.qf ? { "legal.qf": Number(qf) } : {}),
      ...(fields.number ? { "legal.cafOrSecu": number } : {}),
      "crm.cafAnsweredAt": FieldValue.serverTimestamp(),
      "crm.lastContactAt": FieldValue.serverTimestamp(),
      "crm.lastContactType": "caf",
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.update(request, { submittedAt: FieldValue.serverTimestamp() });
    transaction.create(booking.collection("activity").doc(), {
      type: "caf",
      actorName: "Famille",
      summary: fields.qf && fields.number
        ? "Quotient familial et numéro d’allocataire transmis par la famille."
        : fields.qf ? "Quotient familial transmis par la famille." : "Numéro d’allocataire transmis par la famille.",
      createdAt: FieldValue.serverTimestamp(),
    });
    return { complete: true };
  });
}
