
import { FieldValue } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { normalizeReservationStatus } from "@/src/lib/reservations";
import { CHILD_DOCUMENT_ACCESS, CHILD_DOCUMENT_TYPES } from "@/src/lib/sessionOperations";
import { bookingBelongsToSession, bookingChildren, bookingDetails, CHILD_DOCUMENT_COLLECTION, displayChildDocument, sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { downloadSessionFile, isOperationId } from "@/src/lib/serverSessionFiles";
import { requireSessionAccess, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { serverActivity } from "@/src/lib/serverReservationActivity";

async function openBooking(access, id) {
  if (!id || id.length > 160 || /[/\\]/.test(id)) throw sessionError("Dossier introuvable.", 404);
  const ref = access.db.collection(COLLECTIONS.RESERVATIONS).doc(id);
  const entry = await ref.get();
  const booking = entry.data();
  if (!booking || normalizeReservationStatus(booking.status) !== "validated" || (booking.archived && !access.office)
      || !(await bookingBelongsToSession(booking, access))) throw sessionError("Dossier introuvable.", 404);
  return entry;
}

export async function GET(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, CHILD_DOCUMENT_ACCESS);
    const query = new URL(request.url).searchParams;
    if (query.has("fichier")) {
      const id = query.get("fichier");
      if (!isOperationId(id)) throw sessionError("Fichier introuvable.", 404);
      const entry = await openBooking(access, query.get("dossier"));
      const document = await entry.ref.collection(CHILD_DOCUMENT_COLLECTION).doc(id).get();
      return await downloadSessionFile(document.data());
    }

    const bookings = await sessionFamilyBookings(access, { details: true });
    const dossiers = await Promise.all(bookings.map(async (entry) => {
      const booking = entry.data();
      const details = bookingDetails(booking);
      const documents = await entry.ref.collection(CHILD_DOCUMENT_COLLECTION).orderBy("createdAt", "desc").get();
      return {
        id: entry.id, reference: booking.numeroDeReservation || "", ...details,
        documents: documents.docs.map((document) => displayChildDocument(document, details.children)),
      };
    }));
    dossiers.sort((left, right) => (left.children[0]?.name || "").localeCompare(right.children[0]?.name || "", "fr"));
    return sessionJson({ dossiers, canReview: !access.archived, preview: Boolean(access.preview) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, CHILD_DOCUMENT_ACCESS);
    if (access.archived) throw sessionError("Cette session est archivée.", 403);
    const body = await request.json().catch(() => null);
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!isOperationId(body?.id) || typeof body.dossier !== "string" || !["accepted", "rejected"].includes(body.status)
        || note.length > 300 || (body.status === "rejected" && !note)) throw sessionError("Indiquez le motif de votre demande de remplacement.", 400);

    const booking = await openBooking(access, body.dossier);
    const document = booking.ref.collection(CHILD_DOCUMENT_COLLECTION).doc(body.id);
    await access.db.runTransaction(async (transaction) => {
      const [fresh, existing] = await transaction.getAll(booking.ref, document);
      const data = fresh.data();
      if (!data || data.archived || normalizeReservationStatus(data.status) !== "validated"
          || !(await bookingBelongsToSession(data, access)) || !existing.exists) throw sessionError("Pièce introuvable.", 404);
      if (body.status === "accepted" && !bookingChildren(data).some((child) => child.key === existing.data().childKey)) {
        throw sessionError("L’enfant a changé dans la réservation. Demandez à la famille de redéposer la pièce.", 409);
      }
      if (existing.data().status !== "received") throw sessionError("Cette pièce a déjà été contrôlée. Actualisez la liste.", 409);
      transaction.update(document, { status: body.status, reviewNote: note, reviewedBy: access.actor, reviewedAt: FieldValue.serverTimestamp() });
      const piece = existing.data();
      const label = CHILD_DOCUMENT_TYPES.find((item) => item.key === piece.type)?.label || "Document";
      transaction.set(booking.ref.collection("activity").doc(), {
        ...serverActivity("document", access.actor.name, {
          summary: (body.status === "accepted" ? "Pièce acceptée · " : "Pièce à remplacer · ") + label + " · " + (piece.childName || "") + (note ? "\n" + note : ""),
        }),
        actorUid: access.actor.uid,
      });
    });
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
