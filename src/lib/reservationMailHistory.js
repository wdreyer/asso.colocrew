import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { normalizeReservationStatus } from "@/src/lib/reservations";
import { quoteEmailVersion, quoteVersion } from "@/src/lib/reservationQuote";
import { normalizedEmail, prepareCafReservationLink } from "@/src/lib/serverReservationCaf";

export async function prepareReservationMail({ reservationId, requestId, actor, to, subject, html, template, attachments, pricingVersion, includeCaf = false }) {
  if (!/^[\w-]{1,128}$/.test(reservationId || "") || !/^[\w-]{1,64}$/.test(requestId || "")) {
    throw Object.assign(new Error("Réservation ou identifiant d’envoi invalide."), { status: 400 });
  }
  if (Buffer.byteLength(html, "utf8") > 300000) {
    throw Object.assign(new Error("Le contenu de l’email est trop volumineux."), { status: 413 });
  }
  const db = adminDb();
  const reservation = db.collection(COLLECTIONS.RESERVATIONS).doc(reservationId);
  const entry = reservation.collection("activity").doc("email-" + requestId);
  return db.runTransaction(async (transaction) => {
    const [booking, previous] = await Promise.all([transaction.get(reservation), transaction.get(entry)]);
    if (!booking.exists) throw Object.assign(new Error("Réservation introuvable."), { status: 404 });
    if (previous.exists && previous.get("delivery") !== "failed") {
      const duplicateStatus = previous.get("delivery");
      return { duplicate: true, sent: duplicateStatus === "sent" };
    }

    const data = booking.data();
    if (pricingVersion !== undefined && pricingVersion !== quoteEmailVersion(data)) {
      throw Object.assign(new Error("Le tarif ou le paiement a changé. Actualisez le devis avant de l’envoyer."), { status: 409 });
    }
    const sentVersion = pricingVersion !== undefined ? quoteVersion(data) : "";
    if (includeCaf && normalizedEmail(to) !== normalizedEmail(data.legal?.email || data.email)) {
      throw Object.assign(new Error("La demande CAF doit être envoyée à l’adresse de la famille."), { status: 409 });
    }
    const cafReservationToken = includeCaf ? prepareCafReservationLink(transaction, booking) : null;
    // Le contenu est gardé pour tout dossier en cours, validé compris : l'historique suit la famille jusqu'au séjour.
    const keepContent = !booking.get("archived");
    const openRequest = ["pending", "waitlist"].includes(normalizeReservationStatus(booking.get("status")));
    transaction.set(entry, {
      type: "email",
      delivery: "sending",
      createdAt: FieldValue.serverTimestamp(),
      actorUid: actor.uid,
      actorEmail: actor.email,
      ...(keepContent ? { actorName: actor.name, subject, recipient: to, template, html, attachments } : {}),
    });
    // Seuls les emails écrits par l'équipe sur une demande ouverte comptent comme un contact (suivi CRM).
    return { entry, reservation, sentVersion, cafReservationToken, countsAsContact: keepContent && openRequest && actor.uid !== "automation" };
  });
}

export async function sendReservationMail(operation, send, sendCopy) {
  if (operation?.duplicate) {
    return operation.sent
      ? Response.json({ success: true })
      : Response.json({ error: "Cet envoi a déjà été traité ou est en cours." }, { status: 409 });
  }
  let info;
  try {
    info = await send();
  } catch (error) {
    await operation?.entry?.update({ delivery: "failed" }).catch((logError) => console.error("Échec de journalisation", logError));
    throw error;
  }
  let warning;
  try {
    if (operation?.entry) {
      const { entry, reservation, countsAsContact, sentVersion, cafReservationToken } = operation;
      await entry.firestore.runTransaction(async (transaction) => {
        const latest = countsAsContact ? await transaction.get(reservation) : null;
        transaction.update(entry, { delivery: "sent", createdAt: FieldValue.serverTimestamp() });
        if (latest?.exists) {
          const fields = {
            "crm.lastContactAt": FieldValue.serverTimestamp(),
            "crm.lastContactType": "email",
            ...(cafReservationToken ? { "crm.cafRequestedAt": FieldValue.serverTimestamp() } : {}),
          };
          if (sentVersion && sentVersion === quoteVersion(latest.data())) {
            fields["crm.sentQuoteVersion"] = sentVersion;
            fields["crm.quoteSentAt"] = FieldValue.serverTimestamp();
          }
          transaction.update(reservation, fields);
        }
      });
    }
  } catch (error) {
    console.error("Email envoyé, historique indisponible", error);
    warning = "Email envoyé. Historique indisponible.";
  }
  try {
    await sendCopy();
  } catch (error) {
    console.error("Copie administrative indisponible", error);
    warning ||= "Email envoyé à la famille. La copie administrative a échoué.";
  }
  return Response.json({ success: true, messageId: info.messageId, ...(warning ? { warning } : {}) });
}
