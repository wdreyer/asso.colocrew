/**
 * Consentement aux traceurs (CNIL) et événements de conversion.
 *
 * - Une seule catégorie pour l'instant : « Publicité » (Google Ads, compte Ad Grants, via le conteneur
 *   GTM ci-dessous). Désactivée par défaut ; rien ne se charge avant l'accord.
 * - Le choix, accord comme refus, est gardé 6 mois dans le navigateur, puis redemandé.
 * - Les événements ne partent dans le dataLayer qu'avec l'accord, et sans aucune donnée personnelle.
 * Pour ajouter une catégorie (mesure d'audience…), l'ajouter à CONSENT_CATEGORIES et à consentModeState.
 */

export const GTM_CONTAINER_ID = "GTM-PJN4PM8L";

export const CONSENT_CATEGORIES = [
  {
    key: "ads",
    label: "Publicité",
    description: "Mesure de l’efficacité de nos annonces Google Ads (programme Ad Grants pour les associations) : savoir si une visite venue d’une annonce aboutit à une demande d’estimation.",
  },
];

const STORAGE_KEY = "colocrew_consent";
const VERSION = 1;
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000; // 6 mois
/** Consent Mode v2 : tout refusé par défaut, posé dans le <head> avant toute balise. */
export const CONSENT_DEFAULT_SCRIPT = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});
gtag('set','ads_data_redaction',true);`;

export const CONSENT_EVENT = "colocrew:consent";
export const OPEN_CONSENT_EVENT = "colocrew:open-consent";

/** Pas de traceur sur les espaces privés : dashboard, espace équipe, dossiers des familles. */
const PRIVATE_PREFIXES = ["/dashboard", "/espace-equipe", "/reservation"];

export function isTrackedPath(pathname) {
  const path = String(pathname || "/");
  return !PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}

/** Choix enregistré et encore valable, sinon null (à redemander). */
export function readConsent() {
  if (typeof window === "undefined") return null;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (!stored || stored.version !== VERSION) return null;
    if (!(Date.now() - new Date(stored.date).getTime() < MAX_AGE_MS)) return null;
    return { ads: stored.ads === true, date: stored.date };
  } catch {
    return null;
  }
}

export function hasAdsConsent() {
  return readConsent()?.ads === true;
}

/** État Google Consent Mode v2 qui correspond au choix. */
export function consentModeState(choice) {
  const ads = choice?.ads ? "granted" : "denied";
  return { ad_storage: ads, ad_user_data: ads, ad_personalization: ads, analytics_storage: "denied" };
}

function gtag() {
  window.dataLayer = window.dataLayer || [];
  // Consent Mode attend l'objet `arguments`, pas un tableau.
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments);
}

/** Cookies des traceurs (Google Ads, et ceux d'anciens traceurs du site : Analytics, TikTok). */
const TRACKER_COOKIE = /^(_gcl_|_gac_|FPGCL|_ga$|_ga_|_gid$|_gat|_ttp$|_tt_|ttcsid|tt_|_fbp$)/;

export function clearTrackerCookies() {
  const host = window.location.hostname;
  const parts = host.split(".");
  const domains = ["", host];
  for (let index = 1; index < parts.length - 1; index += 1) domains.push("." + parts.slice(index).join("."));
  for (const entry of document.cookie.split(";")) {
    const name = entry.split("=")[0].trim();
    if (!name || !TRACKER_COOKIE.test(name)) continue;
    for (const domain of domains) {
      document.cookie = name + "=; Max-Age=0; path=/" + (domain ? "; domain=" + domain : "");
    }
  }
}

/** Enregistre le choix et prévient la page. Un retrait d'accord arrête les traceurs et efface leurs cookies. */
export function saveConsent(choice) {
  const previous = readConsent();
  const next = { version: VERSION, ads: choice.ads === true, date: new Date().toISOString() };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  gtag("consent", "update", consentModeState(next));
  if (!next.ads) clearTrackerCookies();
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: next }));
  // Le conteneur déjà chargé ne se décharge pas : la page se recharge sans lui.
  if (previous?.ads && !next.ads && window.google_tag_manager) window.location.reload();
  return next;
}

export function openConsentManager() {
  window.dispatchEvent(new CustomEvent(OPEN_CONSENT_EVENT));
}

/**
 * Paramètres autorisés dans le dataLayer : jamais de nom, e-mail, téléphone, date de naissance, QF,
 * n° CAF ni d'information sur l'enfant. Tout autre paramètre est ignoré.
 */
const ALLOWED_PARAMS = new Set(["sejour", "ville_depart"]);

function cleanParams(params) {
  return Object.fromEntries(Object.entries(params || {})
    .filter(([key, value]) => ALLOWED_PARAMS.has(key) && value != null && value !== "")
    .map(([key, value]) => [key, String(value).slice(0, 80)]));
}

/** Événement de conversion, seulement avec l'accord « Publicité » et sur une page suivie. */
export function trackEvent(event, params = {}) {
  if (typeof window === "undefined" || !hasAdsConsent() || !isTrackedPath(window.location.pathname)) return false;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...cleanParams(params) });
  return true;
}

/**
 * Même chose, et attend que le conteneur ait traité l'événement (au plus `timeout` ms) : à utiliser
 * avant de quitter la page. Sans accord ou sans conteneur chargé, se résout tout de suite.
 */
export function trackEventBeforeLeaving(event, params = {}, timeout = 1000) {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !hasAdsConsent() || !isTrackedPath(window.location.pathname)) return resolve(false);
    let done = false;
    const finish = (sent) => { if (!done) { done = true; resolve(sent); } };
    const loaded = Boolean(window.google_tag_manager?.[GTM_CONTAINER_ID]);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event, ...cleanParams(params),
      ...(loaded ? { eventCallback: () => finish(true), eventTimeout: timeout } : {}),
    });
    if (loaded) setTimeout(() => finish(true), timeout + 100);
    else finish(true);
  });
}
