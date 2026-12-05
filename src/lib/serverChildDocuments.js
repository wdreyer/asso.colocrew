
import { createHash } from "node:crypto";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { adminDb } from "@/src/lib/serverFirebase";
import { normalizeReservationStatus, reservationSessionId } from "@/src/lib/reservations";
import { isReservationAccessToken } from "@/src/lib/serverReservationCaf";
import { sessionError } from "@/src/lib/serverSessionAccess";

export const CHILD_DOCUMENT_COLLECTION = "child_documents";

export async function familyBooking(token) {
  if (!isReservationAccessToken(token)) throw sessionError("Réservation introuvable.", 404);
  const booking = await adminDb().collection(COLLECTIONS.RESERVATIONS).where("tokenUnique", "==", token).limit(1).get();
  const entry = booking.docs[0];
  if (!entry) throw sessionError("Réservation introuvable.", 404);
  return entry;
}

export function acceptsFamilyDocuments(booking) {
  return booking && !booking.archived && ["pending", "validated"].includes(normalizeReservationStatus(booking.status));
}

export function bookingChildren(booking) {
  const fallback = booking.child || booking.participant;
  const children = Array.isArray(booking.minor?.children) && booking.minor.children.length
    ? booking.minor.children : fallback ? [fallback] : [];
  const counts = new Map();
  return children.map((raw, index) => {
    const child = raw || {};
    const name = [child.firstName || child.prenom, child.lastName || child.nom].filter(Boolean).join(" ").trim()
      || child.name || "Enfant " + (index + 1);
    const identity = JSON.stringify([String(name).normalize("NFC").toLowerCase().replace(/\s+/g, " "), child.birthDate || child.dateNaissance || ""]);
    const occurrence = (counts.get(identity) || 0) + 1;
    counts.set(identity, occurrence);
    // A replacement in the reservation never inherits another child's private documents.
    const key = createHash("sha256").update(identity + ":" + occurrence).digest("hex");
    return { key, name };
  });
}

export function displayChildDocument(entry, children) {
  const { childKey, childName, type, status, fileName, createdAt, reviewNote } = entry.data();
  return {
    id: entry.id, childKey, childName, type, status, fileName, reviewNote,
    needsAssignment: !children.some((child) => child.key === childKey),
    createdAt: createdAt?.toDate?.().toISOString() || null,
  };
}

export async function bookingBelongsToSession(booking, { session, getCatalog }) {
  if (booking.sejour?.sessionId) return booking.sejour.sessionId === session.id;
  const catalog = await getCatalog();
  const id = reservationSessionId(booking);
  if (id && catalog.some((item) => item.id === id)) return id === session.id;
  const matches = catalog.filter((item) => reservationSessionId(booking, [item]) === item.id);
  return matches.length === 1 && matches[0].id === session.id;
}

// Champs d'argent, lus seulement par le bureau (production) : jamais pour l'équipe ni la direction.
const MONEY_FIELDS = ["finalPrice", "payment", "finance", "transport", "transportFee", "pricing"];

export async function sessionFamilyBookings(access, { statuses = ["validated"], includeArchived = access.office, withMoney = false } = {}) {
  const { db, session } = access;
  const reservations = db.collection(COLLECTIONS.RESERVATIONS);
  const dateQuery = (field) => reservations.where(field, ">=", session.startDate).where(field, "<=", session.startDate + "\uf8ff");
  const queries = [reservations.where("sejour.sessionId", "==", session.id), dateQuery("sejour.startDate"), dateQuery("sejourStartDate")];
  const snapshots = await Promise.all(queries.map((query) => query
    .select("sejour", "sejourStartDate", "sejourName", "minor.children", "minor.numberOfChildren", "payment.childCount",
      "child", "participant", "status", "archived", "numeroDeReservation", ...(withMoney ? MONEY_FIELDS : [])).get()));
  const unique = new Map(snapshots.flatMap((snapshot) => snapshot.docs.map((entry) => [entry.id, entry])));
  const entries = await Promise.all([...unique.values()].map(async (entry) => {
    const booking = entry.data();
    if (!statuses.includes(normalizeReservationStatus(booking.status)) || (!includeArchived && booking.archived)) return null;
    return await bookingBelongsToSession(booking, access) ? entry : null;
  }));
  return entries.filter(Boolean);
}
