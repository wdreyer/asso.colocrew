import { stayDay } from "./stayDates";

/**
 * Codes promo saisis par les familles dans le formulaire de réservation.
 * `percent` : remise sur le prix du séjour (hors transport et assurance), cumulable avec la remise fratrie.
 * `amount` : montant fixe retiré du total de la réservation.
 * `until` : dernier jour où le code est accepté (inclus, heure de Paris).
 * `sessions` : seules les sessions qui commencent entre ces deux jours en profitent ; `scope` le dit aux familles.
 */
export const PROMO_CODES = {
  NOEL: { kind: "amount", value: 50 },
  NOEL2027: {
    kind: "percent",
    value: 10,
    until: "2026-12-31",
    sessions: { from: "2026-12-01", to: "2027-04-30" },
    scope: "séjours d'hiver 2027",
    // Séjours nommés dans le bandeau : écrits ici pour que le bandeau garde la même taille dès l'affichage.
    bannerSejours: ["Ski Camp Évasion"],
  },
};

export function normalizePromoCode(code) {
  return String(code || "").trim().toUpperCase();
}

/** Le code tel qu'il est défini, sans vérifier sa date ni la session : pour relire une réservation passée. */
export function describePromoCode(code) {
  const key = normalizePromoCode(code);
  const promo = Object.hasOwn(PROMO_CODES, key) ? PROMO_CODES[key] : null;
  if (!promo) return null;
  return { code: key, ...promo, label: promo.kind === "percent" ? "-" + promo.value + " %" : "-" + promo.value + " €" };
}

/** Pourquoi un code connu n'est pas accepté : "expired", "session", ou "" s'il l'est. */
export function promoCodeIssue(code, { date = new Date(), startDate = "" } = {}) {
  const promo = describePromoCode(code);
  if (!promo) return "";
  if (promo.until && parisDay(date) > promo.until) return "expired";
  const day = stayDay(startDate);
  if (promo.sessions && day && (day < promo.sessions.from || day > promo.sessions.to)) return "session";
  return "";
}

/** Le code accepté aujourd'hui (et pour la session `startDate` si elle est connue), ou null. */
export function findPromoCode(code, context = {}) {
  const promo = describePromoCode(code);
  return promo && !promoCodeIssue(code, context) ? promo : null;
}

/** Paramètres de `calculateReservationPriceRange` pour un code saisi. */
export function promoPricing(code, context = {}) {
  const promo = findPromoCode(code, context);
  return {
    flatDiscount: promo?.kind === "amount" ? promo.value : 0,
    stayDiscountPercent: promo?.kind === "percent" ? promo.value : 0,
  };
}

/**
 * Campagne mise en avant sur le site public (bandeau et fenêtre d'offre) jusqu'au jour `until`
 * inclus, à l'heure de Paris. Le code lui-même reste valable tant qu'il est dans PROMO_CODES.
 */
export const PROMO_CAMPAIGN = { code: "NOEL2027", until: PROMO_CODES.NOEL2027.until };

/** Le séjour a-t-il une session concernée par le code ? (pour lister les séjours dans l'offre) */
export function promoCoversSejour(code, sejour) {
  const promo = describePromoCode(code);
  if (!promo?.sessions) return Boolean(promo);
  return (sejour?.dates || []).some((session) => !promoCodeIssue(code, { startDate: session?.startDate, date: new Date(0) }));
}

/** « 31 décembre 2026 » : dernier jour de l'offre. */
export function promoCampaignEndLabel() {
  const [year, month, day] = PROMO_CAMPAIGN.until.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
}

function parisDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function promoCampaignActive(date = new Date()) {
  return Boolean(findPromoCode(PROMO_CAMPAIGN.code, { date }));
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
