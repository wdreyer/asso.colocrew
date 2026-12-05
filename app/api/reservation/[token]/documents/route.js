
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/src/lib/serverFirebase";
import { CHILD_DOCUMENT_TYPES } from "@/src/lib/sessionOperations";
import { acceptsFamilyDocuments, bookingChildren, CHILD_DOCUMENT_COLLECTION, displayChildDocument, familyBooking } from "@/src/lib/serverChildDocuments";
import { documentAccessEmail, hasFamilyDocumentAccess, verifyFamilyDocumentAction } from "@/src/lib/serverFamilyDocumentAccess";
import { downloadSessionFile, isOperationId, readSessionForm, recordSessionFile, saveSessionFile } from "@/src/lib/serverSessionFiles";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { serverActivity } from "@/src/lib/serverReservationActivity";

export async function GET(request, { params }) {
  try {
    const { token } = await params;
    const entry = await familyBooking(token);
    const booking = entry.data();
    const collection = entry.ref.collection(CHILD_DOCUMENT_COLLECTION);
    const id = new URL(request.url).searchParams.get("fichier");
    if (!acceptsFamilyDocuments(booking)) {
      if (id !== null) throw sessionError("Fichier introuvable.", 404);
      return sessionJson({ available: false });
    }
    if (!(await hasFamilyDocumentAccess(request, entry))) {
      if (id !== null) throw sessionError("Confirmez votre accès aux pièces du dossier.", 401);
      return sessionJson({ available: true, needsVerification: true, canVerify: Boolean(documentAccessEmail(booking)) });
    }
    if (id !== null) {
      if (!isOperationId(id)) throw sessionError("Fichier introuvable.", 404);
      const document = await collection.doc(id).get();
      return await downloadSessionFile(document.data());
    }
    const children = bookingChildren(booking);
    const documents = await collection.orderBy("createdAt", "desc").get();
    return sessionJson({ available: true, children, documents: documents.docs.map((document) => displayChildDocument(document, children)), canUpload: children.length > 0 });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request, { params }) {
  try {
    const { token } = await params;
    const entry = await familyBooking(token);
    if (!acceptsFamilyDocuments(entry.data())) throw sessionError("Ce dossier ne permet plus de déposer de pièces.", 409);
    if (request.headers.get("content-type")?.startsWith("application/json")) {
      return await verifyFamilyDocumentAction(request, entry, token);
    }
    if (!(await hasFamilyDocumentAccess(request, entry))) throw sessionError("Confirmez votre accès aux pièces du dossier.", 401);
    const form = await readSessionForm(request);
    const id = form.get("id");
    const type = form.get("type");
    const key = form.get("childKey");
    if (!isOperationId(id) || !CHILD_DOCUMENT_TYPES.some((item) => item.key === type)) {
      throw sessionError("Choisissez le type de pièce.", 400);
    }
    if (!bookingChildren(entry.data()).some((child) => child.key === key)) {
      throw sessionError("Choisissez un enfant de cette réservation.", 400);
    }
    const collection = entry.ref.collection(CHILD_DOCUMENT_COLLECTION);
    const document = collection.doc(id);
    if ((await document.get()).exists) return sessionJson({ ok: true });
    const file = await saveSessionFile(form.get("file"), "reservation-child-documents/" + entry.id);
    await recordSessionFile(document, file, () => adminDb().runTransaction(async (transaction) => {
      const [fresh, existing] = await transaction.getAll(entry.ref, document);
      if (existing.exists) return false;
      const booking = fresh.data();
      const child = bookingChildren(booking || {}).find((item) => item.key === key);
      if (!acceptsFamilyDocuments(booking) || booking.tokenUnique !== token || documentAccessEmail(booking) !== documentAccessEmail(entry.data()) || !child) {
        throw sessionError("La réservation a changé. Actualisez le dossier.", 409);
      }
      const others = await transaction.get(collection.limit(60));
      if (others.size >= 60) throw sessionError("Ce dossier a atteint la limite de pièces. Contactez ColoCrew pour compléter votre dossier.", 409);
      transaction.create(document, {
        childKey: key, childName: child.name, type, status: "received", ...file, createdAt: FieldValue.serverTimestamp(),
      });
      // Serialize the per-booking limit even when uploads create different document IDs.
      transaction.update(entry.ref, { childDocumentsUpdatedAt: FieldValue.serverTimestamp() });
      const label = CHILD_DOCUMENT_TYPES.find((item) => item.key === type)?.label || "Document";
      transaction.set(entry.ref.collection("activity").doc("document-" + id),
        serverActivity("document", "Famille", { summary: label + " · " + child.name }));
      return true;
    }));
    return sessionJson({ ok: true }, 201);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
