import { FieldValue } from "firebase-admin/firestore";
import { withDashboardAccess, adminErrorResponse } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { normalizeReservationStatus } from "@/src/lib/reservations";
import { CAF_SECTION_ID, quoteEmailVersion, quoteVersion } from "@/src/lib/reservationQuote";
import { CAF_EMAIL_TEXT } from "@/src/lib/reservationEmailContent";
import { prepareCafReservationLink } from "@/src/lib/serverReservationCaf";
import { whatsappMessageLink, whatsappPhone } from "@/src/lib/reservationWhatsApp";

const privateHeaders = { "Cache-Control": "private, no-store" };
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const draftLifetime = 24 * 60 * 60 * 1000;

async function post(request, _context, actor) {
  try {
    const input = await request.json().catch(() => null);
    if (!input || typeof input.reservationId !== "string" || !/^[\w-]{1,128}$/.test(input.reservationId)
      || typeof input.requestId !== "string" || !/^[\w-]{1,64}$/.test(input.requestId) || !["prepare", "confirm"].includes(input.action)) {
      throw invalid("Demande WhatsApp non valide.");
    }

    const db = adminDb();
    const reservation = db.collection(COLLECTIONS.RESERVATIONS).doc(input.reservationId);
    const draft = reservation.collection("whatsappDrafts").doc(input.requestId);
    const history = reservation.collection("activity").doc("whatsapp-" + input.requestId);
    const result = await db.runTransaction(async (transaction) => {
      const current = await transaction.get(reservation);
      if (!current.exists || current.get("archived")) throw invalid("Réservation indisponible.", 404);
      const data = current.data();
      const [prepared, confirmed] = await Promise.all([transaction.get(draft), transaction.get(history)]);

      if (input.action === "confirm") {
        if (confirmed.exists && confirmed.get("actorUid") === actor.uid) return { confirmed: true };
        if (!prepared.exists || prepared.get("actorUid") !== actor.uid || prepared.get("expiresAt") <= Date.now()) {
          throw invalid("Préparez de nouveau le message WhatsApp.", 409);
        }
        const { expiresAt, sentVersion, includeCaf, ...message } = prepared.data();
        transaction.create(history, {
          ...message, type: "whatsapp", delivery: "sent", createdAt: FieldValue.serverTimestamp(),
        });
        transaction.delete(draft);
        const tracked = ["pending", "waitlist"].includes(normalizeReservationStatus(data.status));
        if (tracked) {
          const fields = {
            "crm.lastContactAt": FieldValue.serverTimestamp(),
            "crm.lastContactType": "whatsapp",
            ...(includeCaf ? { "crm.cafRequestedAt": FieldValue.serverTimestamp() } : {}),
          };
          if (sentVersion && sentVersion === quoteVersion(data)) {
            fields["crm.sentQuoteVersion"] = sentVersion;
            fields["crm.quoteSentAt"] = FieldValue.serverTimestamp();
          }
          transaction.update(reservation, fields);
        }
        return { confirmed: true };
      }

      if (confirmed.exists || prepared.exists) throw invalid("Ce message WhatsApp a déjà été préparé. Préparez un nouveau message.", 409);
      const body = typeof input.text === "string" ? input.text.trim() : "";
      if (!body || body.length > 3000) throw invalid("Renseignez un message de 3 000 caractères maximum.");
      const phone = whatsappPhone(data.legal?.phone || data.legal?.telephone || data.phone);
      if (!phone || phone !== whatsappPhone(input.phone)) {
        throw invalid("Vérifiez le numéro de téléphone enregistré dans le dossier avant de préparer le message.", 409);
      }
      if (input.pricingVersion !== undefined && input.pricingVersion !== quoteEmailVersion(data)) {
        throw invalid("Le tarif ou le paiement a changé. Actualisez le devis avant de l’envoyer.", 409);
      }
      const includeCaf = input.includeCaf === true;
      const requestText = includeCaf ? "\n\nAide CAF\n" + CAF_EMAIL_TEXT + "\nCompléter mes informations CAF :" : "";
      const storedText = body + requestText + (includeCaf ? " lien privé vers la réservation" : "");
      let text = body;
      if (includeCaf) {
        const token = prepareCafReservationLink(transaction, current);
        const url = new URL("/reservation/" + encodeURIComponent(token), process.env.NEXT_PUBLIC_APP_URL || "https://www.colocrew.com");
        url.hash = CAF_SECTION_ID;
        text += requestText + "\n" + url.href;
      }
      transaction.set(draft, {
        actorUid: actor.uid, actorName: actor.name, actorEmail: actor.email,
        recipient: phone, template: String(input.template || "").slice(0, 120), text: storedText,
        attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 2).map((name) => String(name).slice(0, 160)) : [],
        includeCaf, sentVersion: input.pricingVersion === undefined ? "" : quoteVersion(data),
        expiresAt: Date.now() + draftLifetime,
      });
      return { href: whatsappMessageLink(phone, text), text };
    });
    return Response.json(result, { headers: privateHeaders });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export const POST = withDashboardAccess(["reservations"], post);
