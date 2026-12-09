/**
 * Codes promo saisis par les familles dans le formulaire de réservation.
 * `percent` : remise sur le prix du séjour (hors transport et assurance), cumulable avec la remise fratrie.
 * `amount` : montant fixe retiré du total de la réservation.
 */
export const PROMO_CODES = {
  NOEL: { kind: "amount", value: 50 },
  NOEL2027: { kind: "percent", value: 10 },
};

export function normalizePromoCode(code) {
  return String(code || "").trim().toUpperCase();
}

/** Le code reconnu, avec son libellé, ou null. */
export function findPromoCode(code) {
  const key = normalizePromoCode(code);
  const promo = Object.hasOwn(PROMO_CODES, key) ? PROMO_CODES[key] : null;
  if (!promo) return null;
  return { code: key, ...promo, label: promo.kind === "percent" ? "-" + promo.value + " %" : "-" + promo.value + " €" };
}

/** Paramètres de `calculateReservationPriceRange` pour un code saisi. */
export function promoPricing(code) {
  const promo = findPromoCode(code);
  return {
    flatDiscount: promo?.kind === "amount" ? promo.value : 0,
    stayDiscountPercent: promo?.kind === "percent" ? promo.value : 0,
  };
}

/**
 * Campagne mise en avant sur le site public (bandeau et fenêtre d'offre) jusqu'au jour `until`
 * inclus, à l'heure de Paris. Le code lui-même reste valable tant qu'il est dans PROMO_CODES.
 */
export const PROMO_CAMPAIGN = { code: "NOEL2027", until: "2027-01-06" };

function parisDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function promoCampaignActive(date = new Date()) {
  return Boolean(findPromoCode(PROMO_CAMPAIGN.code)) && parisDay(date) <= PROMO_CAMPAIGN.until;
}

const REMEMBERED_KEY = "colocrew-promo-code";
const REMEMBER_DAYS = 30;

/** Garde le code choisi dans l'offre, pour le reporter dans le formulaire de réservation. */
export function rememberPromoCode(code) {
  try {
    localStorage.setItem(REMEMBERED_KEY, JSON.stringify({ code: normalizePromoCode(code), at: Date.now() }));
  } catch {
    // Navigation privée : la famille saisira le code elle-même.
  }
}

export function rememberedPromoCode() {
  try {
    const stored = JSON.parse(localStorage.getItem(REMEMBERED_KEY) || "null");
    if (!stored || Date.now() - Number(stored.at) > REMEMBER_DAYS * 86400000) return "";
    return findPromoCode(stored.code)?.code || "";
  } catch {
    return "";
  }
}
