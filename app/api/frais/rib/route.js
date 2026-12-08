import { FieldValue } from "firebase-admin/firestore";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { isValidIban, normalizeIban } from "@/src/lib/expenseReports";
import { bankSummary, requireExpenseActor, STAFF_BANK_DETAILS } from "@/src/lib/serverExpenseReports";

/**
 * Coordonnées bancaires du membre pour ses remboursements. Le membre les saisit et n'en relit que
 * la version masquée ; seul le siège (fiche de frais ouverte dans le dashboard) lit l'IBAN complet.
 */
export async function GET(request) {
  try {
    const actor = await requireExpenseActor(request);
    if (actor.office) throw sessionError("Ouvrez la fiche de frais pour voir les coordonnées bancaires.", 400);
    return sessionJson({ bank: bankSummary(await actor.db.collection(STAFF_BANK_DETAILS).doc(actor.memberId).get()) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function PUT(request) {
  try {
    const actor = await requireExpenseActor(request);
    if (actor.office) throw sessionError("Chaque membre saisit son RIB depuis l’espace équipe.", 403);
    const body = await request.json().catch(() => null);
    const holder = typeof body?.holder === "string" ? body.holder.trim().replace(/\s+/g, " ") : "";
    const iban = normalizeIban(body?.iban);
    const bic = String(body?.bic || "").replace(/\s/g, "").toUpperCase();
    if (!holder || holder.length > 80) throw sessionError("Indiquez le titulaire du compte.", 400);
    if (!isValidIban(iban)) throw sessionError("Cet IBAN n’est pas valide. Vérifiez-le sur votre RIB.", 400);
    if (bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) throw sessionError("Ce BIC n’est pas valide.", 400);
    const ref = actor.db.collection(STAFF_BANK_DETAILS).doc(actor.memberId);
    await ref.set({ memberId: actor.memberId, holder, iban, bic, updatedByUid: actor.uid, updatedAt: FieldValue.serverTimestamp() });
    return sessionJson({ bank: bankSummary(await ref.get()) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
