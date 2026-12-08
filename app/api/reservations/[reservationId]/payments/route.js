import { FieldValue } from "firebase-admin/firestore";
import { adminErrorResponse, withDashboardAccess } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import {
  FAMILY_PAYMENT_METHODS, MAX_MANUAL_PAYMENTS, manualPaymentSummary, readManualPayments,
} from "@/src/lib/reservationPayments";

const headers = { "Cache-Control": "private, no-store" };
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const euros = (value) => Math.round((Number(value) || 0) * 100) / 100;
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function parisToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function parseAmount(value) {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw invalid("Renseignez un montant valide, avec au plus deux décimales.");
  const amount = euros(raw);
  if (amount <= 0 || amount > 100000) throw invalid("Le montant doit être compris entre 0,01 € et 100 000 €.");
  return amount;
}

function parseDate(value) {
  const date = String(value || "");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const parsed = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  if (!parsed || parsed.toISOString().slice(0, 10) !== date || date < "2020-01-01") throw invalid("Date de réception non valide.");
  if (date > parisToday()) throw invalid("La date de réception ne peut pas être dans le futur.");
  return date;
}

/** Part de la famille connue, comme le webhook Stripe la calcule. */
function familyDue(payment = {}) {
  return Number(payment.resteACharge ?? payment.validatedPrice ?? payment.totalPrice ?? payment.basePrice ?? 0) || 0;
}

/** Champs à écrire pour un nouveau « déjà payé » de la famille, `finance` compris pour les dossiers importés. */
function balancePatch(data, paid, delta) {
  const payment = data.payment || {};
  const due = familyDue(payment);
  const remainingValue = due > 0 ? euros(Math.max(due - paid, 0)) : payment.remainingValue ?? null;
  const paymentStatus = remainingValue === 0 ? "paid" : paid > 0 ? "in_progress" : "not_paid";
  const finance = data.finance;
  const financePaid = finance ? euros(Math.max((Number(finance.paidAmount) || 0) + delta, 0)) : null;
  return {
    result: { alreadyPaid: paid, remainingValue, paymentStatus },
    fields: {
      "payment.alreadyPaid": paid,
      "payment.remainingValue": remainingValue,
      "payment.paymentStatus": paymentStatus,
      ...(finance ? {
        "finance.paidAmount": financePaid,
        "finance.remainingAmount": euros(Math.max((Number(finance.netAmount) || 0) - financePaid, 0)),
        financeUpdatedAt: FieldValue.serverTimestamp(),
      } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    },
  };
}

function currentPaid(data) {
  return euros(data.payment?.alreadyPaid ?? data.finance?.paidAmount ?? 0);
}

function editable(snapshot) {
  if (!snapshot.exists) throw invalid("Réservation introuvable.", 404);
  const data = snapshot.data();
  if (data.archived) throw invalid("Ce dossier est archivé.", 409);
  if (["deleted", "supprimee", "supprimée"].includes(String(data.status || "").toLowerCase())) throw invalid("Ce dossier est supprimé.", 409);
  return data;
}

function historyEntry(actor, type, summary) {
  return {
    type, summary,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.name || actor.email,
    createdAt: FieldValue.serverTimestamp(),
  };
}

async function reservationRef(context) {
  const { reservationId } = await context.params;
  if (!/^[\w-]{1,128}$/.test(reservationId || "")) throw invalid("Réservation introuvable.", 404);
  return adminDb().collection(COLLECTIONS.RESERVATIONS).doc(reservationId);
}

/** Enregistre un paiement reçu de la famille. `id` vient du navigateur : un double clic n'ajoute rien. */
async function post(request, context, actor) {
  try {
    const ref = await reservationRef(context);
    const input = await request.json().catch(() => null);
    const id = String(input?.id || "");
    if (!/^[\w-]{8,64}$/.test(id)) throw invalid("Demande non valide.");
    if (!Object.hasOwn(FAMILY_PAYMENT_METHODS, input?.method)) throw invalid("Choisissez le mode de paiement.");
    const entry = {
      id,
      amount: parseAmount(input.amount),
      method: input.method,
      date: parseDate(input.date),
      reference: text(input.reference, 80),
      note: text(input.note, 200),
      recordedBy: actor.name || actor.email,
      recordedByUid: actor.uid,
      recordedAt: Date.now(),
    };

    const result = await adminDb().runTransaction(async (transaction) => {
      const data = editable(await transaction.get(ref));
      const list = Array.isArray(data.payment?.manualPayments) ? data.payment.manualPayments : [];
      if (list.some((payment) => payment?.id === id)) return balancePatch(data, currentPaid(data), 0).result;
      if (list.length >= MAX_MANUAL_PAYMENTS) throw invalid("Trop de paiements sur ce dossier.");
      const paid = euros(currentPaid(data) + entry.amount);
      const due = familyDue(data.payment);
      if (data.payment?.priceStatus === "validated" && due > 0 && paid > due + 0.004) {
        throw invalid("Ce paiement dépasse ce que la famille doit encore (" + euros(Math.max(due - currentPaid(data), 0)).toFixed(2).replace(".", ",") + " €). Vérifiez le montant ou le devis.");
      }
      const patch = balancePatch(data, paid, entry.amount);
      transaction.update(ref, { ...patch.fields, "payment.manualPayments": [...list, entry] });
      transaction.set(ref.collection("activity").doc("manual-payment-" + id), historyEntry(actor, "payment", manualPaymentSummary(entry)));
      return patch.result;
    });
    return Response.json({ ok: true, ...result, payment: entry }, { headers });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

/** Annule un paiement saisi par erreur : il reste visible, barré, et sort du « déjà payé ». */
async function patch(request, context, actor) {
  try {
    const ref = await reservationRef(context);
    const input = await request.json().catch(() => null);
    const id = String(input?.id || "");
    const reason = text(input?.reason, 200);
    if (input?.action !== "cancel" || !id) throw invalid("Demande non valide.");
    if (!reason) throw invalid("Indiquez pourquoi ce paiement est annulé.");

    const result = await adminDb().runTransaction(async (transaction) => {
      const data = editable(await transaction.get(ref));
      const list = Array.isArray(data.payment?.manualPayments) ? data.payment.manualPayments : [];
      const index = list.findIndex((payment) => payment?.id === id);
      if (index < 0) throw invalid("Paiement introuvable.", 404);
      if (list[index].cancelledAt) return balancePatch(data, currentPaid(data), 0).result;
      const [entry] = readManualPayments({ manualPayments: [list[index]] });
      const paid = euros(Math.max(currentPaid(data) - entry.amount, 0));
      const next = list.map((payment, position) => (position === index
        ? { ...payment, cancelledAt: Date.now(), cancelledBy: actor.name || actor.email, cancelledByUid: actor.uid, cancelReason: reason }
        : payment));
      const update = balancePatch(data, paid, -entry.amount);
      transaction.update(ref, { ...update.fields, "payment.manualPayments": next });
      transaction.set(ref.collection("activity").doc(), historyEntry(actor, "paymentCancelled", manualPaymentSummary(entry) + " · motif : " + reason));
      return update.result;
    });
    return Response.json({ ok: true, ...result }, { headers });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export const POST = withDashboardAccess(["reservations"], post);
export const PATCH = withDashboardAccess(["reservations"], patch);
