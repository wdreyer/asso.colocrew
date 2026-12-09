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
