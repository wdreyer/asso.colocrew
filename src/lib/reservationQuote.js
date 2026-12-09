export const DISCOUNT_REASONS = {
  group: "Inscription groupée",
  sibling: "Fratrie",
  offer: "Offre commerciale",
  promo: "Code promo",
  other: "Autre motif",
};

/** Motifs qui demandent une précision, visible dans le devis : le texte libre, ou le code promo utilisé. */
export const DETAILED_REASONS = ["other", "promo"];

function cents(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const amount = Math.round(Number(text) * 100);
  return amount <= 100_000_000 ? amount : null;
}

export const FUNDER_KINDS = {
  caf: "CAF / VACAF",
  structure: "Structure (ASE, foyer, partenaire)",
  other: "Autre financeur",
};

export const FAMILY_FUNDER = "family";

function euros(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

export function funderLabel(funder) {
  if (funder?.kind === FAMILY_FUNDER) return "Famille";
  const custom = String(funder?.label || "").trim();
  if (funder?.kind === "caf") return custom || FUNDER_KINDS.caf;
  return custom || FUNDER_KINDS[funder?.kind] || FUNDER_KINDS.other;
}

/** Financeurs enregistrés sur le paiement, hors famille. Les anciens dossiers n'ont qu'une aide CAF. */
export function readFunders(payment = {}) {
  if (Array.isArray(payment.funders)) {
    return payment.funders
      .map((funder, index) => ({
        id: String(funder?.id || `${funder?.kind || "other"}-${index}`),
        kind: Object.hasOwn(FUNDER_KINDS, funder?.kind) ? funder.kind : "other",
        label: String(funder?.label || "").trim().slice(0, 80),
        amount: euros(funder?.amount),
        paid: euros(funder?.paid),
      }))
      .filter((funder) => funder.amount > 0 || funder.paid > 0);
  }
  const caf = euros(payment.cafAmount);
  if (payment.cafEligible && caf > 0) {
    return [{ id: "caf", kind: "caf", label: "", amount: caf, paid: euros(payment.cafPaid) }];
  }
  return [];
}

const FUNDER_KIND_KEYS = Object.keys(FUNDER_KINDS);

/**
 * Financeurs saisis dans le devis (hors famille), en centimes. Sans liste, l'ancienne saisie
 * « aide CAF » est reprise comme unique financeur.
 */
function quoteFunders({ funders, cafEligible, cafAmount }) {
  const list = Array.isArray(funders)
    ? funders
    : (cafEligible ? [{ id: "caf", kind: "caf", amount: cafAmount, paid: 0 }] : []);
  const result = [];
  for (const [index, funder] of list.entries()) {
    const value = cents(funder?.amount === "" || funder?.amount == null ? "0" : funder.amount);
    const paid = cents(funder?.paid === "" || funder?.paid == null ? "0" : funder.paid);
    if (value === null || paid === null) return null;
    if (value === 0 && paid === 0) continue;
    const kind = FUNDER_KIND_KEYS.includes(funder?.kind) ? funder.kind : "other";
    result.push({
      id: String(funder?.id || `${kind}-${index}`),
      kind,
      label: String(funder?.label || "").trim().slice(0, 80),
      amountCents: value,
      paidCents: paid,
    });
  }
  return result;
}

export function calculateReservationQuote({ stay, transport, discountKind, discountValue, discountReason, discountDetail, cafEligible, cafAmount, funders }) {
  const base = cents(stay);
  const transportCents = cents(transport || "0");
  const funderCents = quoteFunders({ funders, cafEligible, cafAmount });
  let discount = null;
  let reduction = 0;
  if (base === null || transportCents === null || funderCents === null) {
    return { error: "Renseignez des montants valides, avec au plus deux décimales." };
  }
  if (funderCents.some((funder) => funder.paidCents > funder.amountCents)) {
    return { error: "Le montant reçu d’un financeur ne peut pas dépasser sa participation." };
  }
  const help = funderCents.reduce((sum, funder) => sum + funder.amountCents, 0);
  const cafHelp = funderCents.filter((funder) => funder.kind === "caf").reduce((sum, funder) => sum + funder.amountCents, 0);

  if (discountKind && discountKind !== "none") {
    const value = cents(discountValue);
    const detail = DETAILED_REASONS.includes(discountReason) ? String(discountDetail || "").trim() : "";
    if (!Object.hasOwn(DISCOUNT_REASONS, discountReason) || (DETAILED_REASONS.includes(discountReason) && !detail)) {
      return { error: discountReason === "promo" ? "Indiquez le code promo." : "Sélectionnez le motif de la remise et précisez-le si nécessaire." };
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
  if (help > total) return { error: "Les financeurs ne peuvent pas dépasser le prix total." };
  return {
    baseStayPrice: base / 100,
    netStayPrice: (base - reduction) / 100,
    transport: transportCents / 100,
    discount,
    total: total / 100,
    funders: funderCents.map(({ amountCents, paidCents, ...funder }) => ({ ...funder, amount: amountCents / 100, paid: paidCents / 100 })),
    fundersTotal: help / 100,
    // Champs historiques, lus par les emails, le webhook Stripe et le formulaire CAF des familles.
    cafEligible: cafHelp > 0,
    cafAmount: cafHelp / 100,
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
    funders: readFunders(payment),
    familyTotal: Number(payment.resteACharge ?? Math.max(total - cafAmount, 0)),
    hasBreakdown,
  };
}

export function quoteVersion(booking) {
  const quote = readReservationQuote(booking);
  if (!quote) return "";
  const d = quote.discount;
  // La CAF est déjà comptée par `cafAmount` : seuls les autres financeurs s'ajoutent, et seulement
  // s'il y en a, pour que les devis déjà envoyés gardent la même version.
  const others = (Array.isArray(booking?.payment?.funders) ? booking.payment.funders : [])
    .filter((funder) => funder?.kind !== "caf" && Number(funder?.amount) > 0)
    .map((funder) => [funder.kind, String(funder.label || ""), Number(funder.amount)]);
  return JSON.stringify([quote.baseStayPrice, quote.transport, quote.cafEligible, quote.cafAmount, quote.total,
    quote.familyTotal, d?.kind, d?.value, d?.reason, d?.detail, d?.amount, ...(others.length ? [others] : [])]);
}

export function quoteEmailVersion(booking) {
  return JSON.stringify([quoteVersion(booking), Number(booking?.payment?.alreadyPaid) || 0]);
}

export function discountLabel(discount) {
  if (!discount) return "";
  const reason = DISCOUNT_REASONS[discount.reason] || DISCOUNT_REASONS.other;
  return [reason, discount.detail].filter(Boolean).join(" · ");
}

export const CAF_SECTION_ID = "informations-caf";

export function cafFieldsNeeded(legal = {}) {
  const qf = String(legal?.qf ?? "").trim();
  const number = String(legal?.cafOrSecu ?? "").trim();
  return { qf: !qf || qf === "—", number: !number || number === "—" };
}
