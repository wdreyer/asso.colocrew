import { EDITO_2026 } from "@/src/content/edito2026";
import { SITE_URL, getPublicSejours, getPublishedPages } from "@/src/lib/publicFirestore";
import { sejourPath } from "@/src/lib/sejourUrls";

export const revalidate = 3600;

/** Pages fixes du site, avec leur importance relative. */
const STATIC_PAGES = [
  ["/", 1, "weekly"],
  ["/sejours", 0.9, "weekly"],
  ["/aide-financement", 0.7, "monthly"],
  ["/qui-sommes-nous", 0.6, "monthly"],
  ["/anims", 0.5, "monthly"],
  ["/blog", 0.4, "weekly"],
  ["/merch", 0.4, "monthly"],
  ["/conditions-generales-de-ventes", 0.2, "yearly"],
  ["/mentions-legales", 0.1, "yearly"],
  ["/rgpd", 0.1, "yearly"],
];

// Pages du dashboard qui ne sont pas des pages à part entière (configuration de l'accueil, du blog).
const NOT_PAGES = new Set(["/", "/blog"]);

const date = (value) => {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined;
};

export default async function sitemap() {
  const [sejours, pages] = await Promise.all([getPublicSejours(), getPublishedPages()]);
  const updated = new Map((pages || []).map((page) => [String(page.path).toLowerCase(), date(page.updatedAt)]));
  const entries = STATIC_PAGES.map(([path, priority, changeFrequency]) => ({
    url: SITE_URL + (path === "/" ? "" : path),
    lastModified: updated.get(path),
    changeFrequency,
    priority,
  }));
  if (!EDITO_2026.draft) entries.push({ url: SITE_URL + "/edito-2026", changeFrequency: "monthly", priority: 0.5 });

  const known = new Set(STATIC_PAGES.map(([path]) => path));
  for (const page of pages || []) {
    const path = String(page.path).toLowerCase();
    // Les pages créées dans le dashboard (FAQ, Soutenir…) sont servies à la racine.
    if (known.has(path) || NOT_PAGES.has(path) || !/^\/[a-z0-9-]+$/.test(path)) continue;
    known.add(path);
    entries.push({ url: SITE_URL + path, lastModified: date(page.updatedAt), changeFrequency: "monthly", priority: 0.6 });
  }

  for (const sejour of sejours) {
    entries.push({ url: SITE_URL + sejourPath(sejour), lastModified: date(sejour.updatedAt), changeFrequency: "weekly", priority: 0.9 });
  }
  return entries;
}
