import { FieldValue } from "firebase-admin/firestore";

/**
 * Ligne d'historique écrite par le serveur (famille, Stripe, envoi automatique) dans
 * `reservations/{id}/activity`. `actorName` dit qui est à l'origine : il n'y a pas de compte équipe.
 */
export function serverActivity(type, actorName, fields = {}) {
  return {
    type,
    actorUid: "automation",
    actorEmail: "",
    actorName,
    ...fields,
    createdAt: FieldValue.serverTimestamp(),
  };
}

/** Ajoute une ligne, sans bloquer l'action principale si l'historique est indisponible. */
export async function recordReservationActivity(reservationRef, id, entry) {
  try {
    const activity = reservationRef.collection("activity");
    await (id ? activity.doc(id).set(entry) : activity.add(entry));
  } catch (error) {
    console.error("Historique de réservation indisponible", error);
  }
}
