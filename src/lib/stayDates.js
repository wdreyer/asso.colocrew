/**
 * Dates de séjour : des jours de calendrier, affichés pareil partout dans le monde.
 *
 * Les dates sont stockées à minuit UTC (« 2027-02-13T00:00:00.000Z »). Formatée dans le fuseau du
 * visiteur, cette valeur devient le 12 février aux États-Unis. On lit donc le jour du calendrier
 * (« 2027-02-13 »), on le place à midi UTC, et on le formate toujours dans le même fuseau.
 */
export const STAY_TIME_ZONE = "Europe/Paris";

const DAY_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;
const dayKeyFormat = new Intl.DateTimeFormat("en-CA", { timeZone: STAY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

function toInstant(value) {
  if (value instanceof Date) return value;
  if (typeof value?.toDate === "function") return value.toDate(); // Timestamp Firestore
  if (typeof value === "object" && value && Number.isFinite(value.seconds ?? value._seconds)) {
    return new Date((value.seconds ?? value._seconds) * 1000);
  }
  return new Date(value);
}

/** Jour de calendrier « AAAA-MM-JJ » d'une date de séjour, ou "" si elle est illisible. */
export function stayDay(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string") {
    const day = DAY_PREFIX.exec(value.trim());
    if (day) return `${day[1]}-${day[2]}-${day[3]}`;
  }
  const instant = toInstant(value);
  return Number.isNaN(instant.getTime()) ? "" : dayKeyFormat.format(instant);
}

/** Date à midi UTC du jour de séjour (même jour dans tous les fuseaux), ou Date invalide. */
export function stayDate(value) {
  const day = stayDay(value);
  return new Date(day ? `${day}T12:00:00Z` : NaN);
}

/** « 13 février 2027 » par défaut ; `options` d'Intl pour un autre format. Le fuseau reste fixe. */
export function formatStayDate(value, options = { day: "numeric", month: "long", year: "numeric" }) {
  const date = stayDate(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", { ...options, timeZone: STAY_TIME_ZONE });
}

/** Mois en toutes lettres, avec majuscule si demandé : « février » / « Février ». */
export function formatStayMonth(value, { capitalize = false } = {}) {
  const month = formatStayDate(value, { month: "long" });
  return capitalize ? month.charAt(0).toUpperCase() + month.slice(1) : month;
}

/**
 * Période d'un séjour : « 13 – 19 févr. 2027 », « 28 févr. – 6 mars 2027 » (month: "short", par défaut)
 * ou « 13 février – 19 février 2027 » avec month: "long".
 */
export function formatStayRange(start, end, { month = "short", separator = " – " } = {}) {
  const startDay = stayDay(start);
  const endDay = stayDay(end);
  if (!startDay) return "";
  if (!endDay) return formatStayDate(start, { day: "numeric", month, year: "numeric" });
  const sameYear = startDay.slice(0, 4) === endDay.slice(0, 4);
  const sameMonth = sameYear && startDay.slice(5, 7) === endDay.slice(5, 7);
  const endLabel = formatStayDate(end, { day: "numeric", month, year: "numeric" });
  const startLabel = sameMonth && month === "short"
    ? String(Number(startDay.slice(8, 10)))
    : formatStayDate(start, sameYear ? { day: "numeric", month } : { day: "numeric", month, year: "numeric" });
  return `${startLabel}${separator}${endLabel}`;
}

/** Année et mois (1–12) du jour de séjour, sans dépendre du fuseau. */
export function stayYearMonth(value) {
  const day = stayDay(value);
  return day ? { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) } : null;
}
