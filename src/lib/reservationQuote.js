export const DISCOUNT_REASONS = {
  group: "Inscription groupée",
  sibling: "Fratrie",
  offer: "Offre commerciale",
  other: "Autre motif",
};

function cents(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const amount = Math.round(Number(text) * 100);
  return amount <= 100_000_000 ? amount : null;
}

export function calculateReservationQuote({ stay, transport, discountKind, discountValue, discountReason, discountDetail, cafEligible, cafAmount }) {
  const base = cents(stay);
  const transportCents = cents(transport || "0");
  const help = cafEligible ? cents(cafAmount) : 0;
  let discount = null;
  let reduction = 0;
  if (base === null || transportCents === null || help === null) {
    return { error: "Renseignez des montants valides, avec au plus deux décimales." };
  }

  if (discountKind && discountKind !== "none") {
    const value = cents(discountValue);
    const detail = discountReason === "other" ? String(discountDetail || "").trim() : "";
    if (!Object.hasOwn(DISCOUNT_REASONS, discountReason) || (discountReason === "other" && !detail)) {
      return { error: "Sélectionnez le motif de la remise et précisez-le si nécessaire." };
    }
    if (value === null || value <= 0 || !["percent", "amount"].includes(discountKind) || (discountKind === "percent" && value > 10000)) {
      return { error: "Renseignez une remise positive. Un pourcentage est limité à 100 %." };
    }
    reduction = discountKind === "percent" ? Math.round(base * value / 10000) : value;
    if (reduction > base || reduction === 0) return { error: "La remise doit être comprise entre 0,01 € et le prix du séjour." };
    discount = { kind: discountKind, value: value / 100, reason: discountReason, detail: detail.slice(0, 120), amount: reduction / 100 };
  }

  const total = base - reduction + transportCents;
  if (total <= 0) return { error: "Le total du devis doit être supérieur à 0 €." };
  if (help > total) return { error: "L’aide CAF ne peut pas dépasser le total du devis." };
  return {
    baseStayPrice: base / 100,
    netStayPrice: (base - reduction) / 100,
    transport: transportCents / 100,
    discount,
    total: total / 100,
    cafEligible: Boolean(cafEligible),
    cafAmount: help / 100,
    familyTotal: (total - help) / 100,
  };
}

export function readReservationQuote(booking) {
  const payment = booking?.payment || {};
  const rawTotal = booking?.finalPrice ?? payment.validatedPrice ?? (payment.priceStatus === "validated" ? payment.totalPrice : 0);
  const total = Number(rawTotal) || 0;
  if (total <= 0) return null;
  const transport = Number(booking?.transport?.fee ?? booking?.transportFee) || 0;
  const stored = payment.quote;
  const hasBreakdown = Boolean(stored && Number.isFinite(stored.baseStayPrice)
    && Math.round((stored.baseStayPrice - (stored.discount?.amount || 0) + transport) * 100) === Math.round(total * 100));
  const cafAmount = Number(payment.cafAmount) || 0;
  return {
    baseStayPrice: hasBreakdown ? stored.baseStayPrice : Math.max(total - transport, 0),
    netStayPrice: Math.max(total - transport, 0),
    discount: hasBreakdown ? stored.discount || null : null,
    transport,
    total,
    cafEligible: Boolean(payment.cafEligible),
    cafAmount,
    familyTotal: Number(payment.resteACharge ?? Math.max(total - cafAmount, 0)),
    hasBreakdown,
  };
}

export function quoteVersion(booking) {
  const quote = readReservationQuote(booking);
  if (!quote) return "";
  const d = quote.discount;
  return JSON.stringify([quote.baseStayPrice, quote.transport, quote.cafEligible, quote.cafAmount, quote.total,
    quote.familyTotal, d?.kind, d?.value, d?.reason, d?.detail, d?.amount]);
}

export function quoteEmailVersion(booking) {
  return JSON.stringify([quoteVersion(booking), Number(booking?.payment?.alreadyPaid) || 0]);
}

export function discountLabel(discount) {
  if (!discount) return "";
  const reason = DISCOUNT_REASONS[discount.reason] || DISCOUNT_REASONS.other;
  return [reason, discount.detail].filter(Boolean).join(" · ");
}

export function cafFieldsNeeded(legal = {}) {
  const qf = String(legal.qf ?? "").trim();
  const number = String(legal.cafOrSecu ?? "").trim();
  return { qf: !qf || qf === "—", number: !number || number === "—" };
}

export const CAF_EMAIL_TEXT = "Si votre quotient familial est inférieur à 950 €, vous pourriez bénéficier d’une aide pour ce séjour, selon les conditions de votre CAF. Transmettez-nous les informations manquantes, dont votre numéro d’allocataire CAF si nécessaire, pour que nous puissions vérifier vos droits.";
