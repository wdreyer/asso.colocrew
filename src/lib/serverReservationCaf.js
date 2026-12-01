import { createHash, randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { cafFieldsNeeded } from "@/src/lib/reservationQuote";
import { normalizeReservationStatus } from "@/src/lib/reservations";

const hash = (token) => createHash("sha256").update(token).digest("hex");
const normalizedEmail = (email) => String(email || "").trim().toLowerCase();

export function isReservationAccessToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(token);
}

export function familyCafFields(booking) {
  if (!booking || booking.archived || !["pending", "waitlist", "validated"].includes(normalizeReservationStatus(booking.status))) return null;
  return cafFieldsNeeded(booking.legal);
}

export function prepareCafReservationLink(transaction, reservation, recipient) {
  const data = reservation.data();
  const fields = familyCafFields(data);
  if (!fields || (!fields.qf && !fields.number) || normalizeReservationStatus(data.status) === "validated"
    || normalizedEmail(recipient) !== normalizedEmail(data.legal?.email || data.email)) {
    throw Object.assign(new Error("La demande CAF doit être envoyée à l’adresse de la famille et porter sur des informations manquantes."), { status: 409 });
  }
  if (isReservationAccessToken(data.tokenUnique)) return data.tokenUnique;

  // Older bookings prepared by the team may have no link to the family portal yet.
  const token = randomBytes(16).toString("hex");
  transaction.update(reservation.ref, { tokenUnique: token });
  return token;
}

function recordCafResponse(transaction, booking, fields, body) {
  if (!fields.qf && !fields.number) return { complete: true };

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
  transaction.create(booking.collection("activity").doc(), {
    type: "caf",
    actorName: "Famille",
    summary: fields.qf && fields.number
      ? "Quotient familial et numéro d’allocataire transmis par la famille."
      : fields.qf ? "Quotient familial transmis par la famille." : "Numéro d’allocataire transmis par la famille.",
    createdAt: FieldValue.serverTimestamp(),
  });
  return { complete: true };
}

export async function submitFamilyCaf(token, body) {
  const db = adminDb();
  const lookup = db.collection(COLLECTIONS.RESERVATIONS).where("tokenUnique", "==", token).limit(1);
  return db.runTransaction(async (transaction) => {
    const [booking] = (await transaction.get(lookup)).docs;
    const fields = familyCafFields(booking?.data());
    return fields ? recordCafResponse(transaction, booking.ref, fields, body) : null;
  });
}

// Previously issued CAF links keep their original, limited access and expiration.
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
    const missing = familyCafFields(data);
    if (!missing || snapshot.get("recipient") !== normalizedEmail(data.legal?.email || data.email)) return null;

    const fields = {
      qf: Boolean(snapshot.get("fields.qf") && missing.qf),
      number: Boolean(snapshot.get("fields.number") && missing.number),
    };
    if (!fields.qf && !fields.number) return { complete: true };
    if (body.submit !== true) return { fields };

    const result = recordCafResponse(transaction, booking, fields, body);
    if (result.complete) transaction.update(request, { submittedAt: FieldValue.serverTimestamp() });
    return result;
  });
}
