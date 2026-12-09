import { isHiddenSejour } from "@/src/lib/availability";

/** "Ski Camp Évasion" → "ski-camp-evasion". */
export function slugify(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " et ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

/**
 * Adresse publique d'un séjour : le `slug` enregistré, sinon le nom. Les fiches créées depuis le
 * dashboard ont un identifiant Firestore illisible : il ne doit jamais apparaître dans l'adresse.
 */
export function sejourSlug(sejour) {
  return slugify(sejour?.slug) || slugify(sejour?.name) || String(sejour?.id || "");
}

export function sejourPath(sejour) {
  return "/sejours/" + encodeURIComponent(sejourSlug(sejour));
}

/**
 * Le séjour qu'une adresse désigne : identifiant (anciens liens), slug actuel ou ancien.
 * Un séjour en ligne passe avant une fiche archivée qui porterait le même nom.
 */
export function findSejourByPath(sejours, value) {
  const wanted = String(value || "");
  const key = slugify(wanted);
  const matches = (sejour) => sejour.id === wanted
    || (key && (sejourSlug(sejour) === key || (Array.isArray(sejour.previousSlugs) && sejour.previousSlugs.includes(key))));
  const found = sejours.filter(matches);
  return found.find((sejour) => !isHiddenSejour(sejour)) || found[0] || null;
}
