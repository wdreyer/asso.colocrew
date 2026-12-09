import { isHiddenSejour, upcomingSessions } from "@/src/lib/availability";
import { findSejourByPath } from "@/src/lib/sejourUrls";

/**
 * Lecture serveur des collections publiques (séjours, pages), pour que Google reçoive des pages
 * déjà remplies. Passe par l'API REST de Firestore : ces collections sont lisibles par tous, donc
 * pas besoin d'identifiants, et Next garde la réponse en cache quelques minutes.
 */
const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "colocrew-5edf9";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const REVALIDATE_SECONDS = 300;

export const SITE_URL = "https://www.colocrew.com";

function decodeValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if ("referenceValue" in value) return value.referenceValue;
  if ("geoPointValue" in value) return value.geoPointValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields);
  return null;
}

function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

async function listCollection(name) {
  const documents = [];
  let pageToken = "";
  do {
    const url = `${BASE}/${name}?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS, tags: ["public-" + name] } });
    if (!response.ok) throw new Error(`Firestore ${name} : ${response.status}`);
    const data = await response.json();
    for (const entry of data.documents || []) {
      documents.push({ id: entry.name.split("/").pop(), ...decodeFields(entry.fields) });
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  return documents;
}

/** Toutes les fiches séjour, en ligne ou non (null si Firestore ne répond pas). */
export async function getAllSejours() {
  try {
    return await listCollection("sejours");
  } catch (error) {
    console.error("Séjours indisponibles côté serveur", error);
    return null;
  }
}

/** Séjours visibles sur le site : en ligne, avec au moins une session à venir. */
export async function getPublicSejours() {
  const all = await getAllSejours();
  return (all || [])
    .map((sejour) => ({ ...sejour, dates: upcomingSessions(sejour.dates) }))
    .filter((sejour) => !isHiddenSejour(sejour) && sejour.dates.length > 0);
}

/** Le séjour qu'une adresse désigne, en ligne seulement ; `undefined` si Firestore ne répond pas. */
export async function getSejourByPath(value) {
  const all = await getAllSejours();
  if (!all) return undefined;
  const found = findSejourByPath(all, value);
  return found && !isHiddenSejour(found) ? found : null;
}

/** Pages du CMS publiées (pages fixes, articles) ; null si Firestore ne répond pas. */
export async function getPublishedPages() {
  try {
    const pages = await listCollection("pages");
    return pages.filter((page) => String(page.status || "published").toLowerCase() === "published" && page.path);
  } catch (error) {
    console.error("Pages indisponibles côté serveur", error);
    return null;
  }
}

/** La page publiée à cette adresse, null si elle n'existe pas, undefined si Firestore ne répond pas. */
export async function getPageByPath(path) {
  const wanted = String(path || "").toLowerCase();
  const pages = await getPublishedPages();
  if (!pages) return undefined;
  return pages
    .filter((page) => String(page.path).toLowerCase() === wanted)
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0] || null;
}

/** Texte brut d'un contenu HTML, raccourci pour une description. */
export function plainText(html, max = 160) {
  const text = String(html || "")
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "’")
    .replace(/&quot;/g, "\"")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).trim() + "…";
}

export function absoluteUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  return SITE_URL + (path.startsWith("/") ? path : "/" + path);
}
