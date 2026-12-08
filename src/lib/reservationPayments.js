/**
 * Paiements de la famille saisis par le bureau (virement, chèque, espèces, ANCV…), rangés dans
 * `payment.manualPayments` de la réservation. Les paiements en ligne Stripe s'ajoutent seuls à
 * `payment.alreadyPaid` : la saisie manuelle augmente ce même total, pour un seul « déjà payé ».
 */
export const FAMILY_PAYMENT_METHODS = {
  transfer: "Virement",
  cheque: "Chèque",
  ancv: "Chèques-vacances ANCV",
  cash: "Espèces",
  card: "Carte bancaire (TPE)",
  other: "Autre",
};

export const MAX_MANUAL_PAYMENTS = 100;

const euros = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** Liste propre des paiements saisis, du plus ancien au plus récent. */
export function readManualPayments(payment = {}) {
  if (!Array.isArray(payment?.manualPayments)) return [];
  return payment.manualPayments
    .filter((entry) => entry && typeof entry.id === "string" && Number(entry.amount) > 0)
    .map((entry) => ({
      id: entry.id,
      amount: euros(entry.amount),
      method: Object.hasOwn(FAMILY_PAYMENT_METHODS, entry.method) ? entry.method : "other",
      date: typeof entry.date === "string" ? entry.date : "",
      reference: String(entry.reference || ""),
      note: String(entry.note || ""),
      recordedBy: String(entry.recordedBy || ""),
      recordedAt: Number(entry.recordedAt) || 0,
      cancelledAt: Number(entry.cancelledAt) || 0,
      cancelledBy: String(entry.cancelledBy || ""),
      cancelReason: String(entry.cancelReason || ""),
    }));
}

/** Somme des paiements saisis et non annulés. */
export function manualPaymentsTotal(payment) {
  return euros(readManualPayments(payment).filter((entry) => !entry.cancelledAt).reduce((sum, entry) => sum + entry.amount, 0));
}

export function paymentDateLabel(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (!match) return "";
  return new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]))
    .toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** « Virement · 300,00 € · reçu le 3 déc. 2026 · réf. VIR-12 » : ligne d'historique. */
export function manualPaymentSummary(entry) {
  const amount = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(entry.amount);
  return [
    FAMILY_PAYMENT_METHODS[entry.method] || FAMILY_PAYMENT_METHODS.other,
    amount,
    entry.date ? "reçu le " + paymentDateLabel(entry.date) : "",
    entry.reference ? "réf. " + entry.reference : "",
    entry.note,
  ].filter(Boolean).join(" · ");
}
