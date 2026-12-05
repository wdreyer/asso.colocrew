/**
 * Avis publics des séjours, calculés côté serveur à partir de la collection `retours`.
 *
 * Les questionnaires contiennent les noms des parents et des enfants et tous les commentaires :
 * la collection n'est lisible que par l'équipe. Le site public passe par /api/retours, qui ne
 * renvoie que des moyennes, des citations courtes et des noms raccourcis ("Marie D.").
 */

export function normalizeForMatch(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "my", "creative", "camp", "sejour", "sejours", "colo", "colocrew", "ete", "summer", "vacances",
  "de", "du", "des", "le", "la", "les",
]);

function tokenSet(value) {
  return new Set(
    normalizeForMatch(value)
      .split(" ")
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

export function isRetourForSejour(retourSejourName, sejourDocId, sejourLabel) {
  const retour = normalizeForMatch(retourSejourName);
  if (!retour) return false;

  const candidates = [sejourDocId, sejourLabel].map(normalizeForMatch).filter(Boolean);
  if (candidates.some((candidate) => retour === candidate || retour.includes(candidate) || candidate.includes(retour))) {
    return true;
  }

  const tokens = new Set([...tokenSet(sejourDocId), ...tokenSet(sejourLabel)]);
  return [...tokens].some((token) => retour.includes(token));
}

/** "Marie-Claire DUPONT" → "Marie-Claire D." ; un seul mot est gardé tel quel. */
export function publicAuthorName(value, fallback = "") {
  const words = String(value || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return fallback;
  const first = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  const initial = words.length > 1 ? ` ${words.at(-1).charAt(0).toUpperCase()}.` : "";
  return first + initial;
}

function retourAuthor(retour) {
  const fallback = retour?.respondentType === "jeune" ? "Jeune" : "Parent";
  return publicAuthorName(retour?.parentName || retour?.respondentName || retour?.childName, fallback);
}

export function buildFeedbackData(retours) {
  const list = Array.isArray(retours) ? retours : [];
  const scores = list
    .map((item) => Number(item.globalScoreNormalized))
    .filter((value) => !Number.isNaN(value));
  const avgGlobal = scores.length
    ? Number((scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(2))
    : null;

  const categoryMap = new Map();
  list.forEach((item) => {
    (item.ratings || []).forEach((rating) => {
      const label = String(rating?.category || "").trim();
      const value = Number(rating?.normalized);
      if (!label || Number.isNaN(value)) return;
      const current = categoryMap.get(label) || { total: 0, count: 0 };
      current.total += value;
      current.count += 1;
      categoryMap.set(label, current);
    });
  });
  const topCategories = [...categoryMap.entries()]
    .map(([label, data]) => ({ label, average: Number((data.total / data.count).toFixed(2)), count: data.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const testimonials = list
    .flatMap((item) => {
      const author = retourAuthor(item);
      const score = Number(item.globalScoreNormalized) || 0;
      return [
        ...(item.highlights || []).map((text) => ({ quote: String(text || "").trim(), min: 30 })),
        ...(item.comments || []).map((comment) => ({ quote: String(comment?.text || "").trim(), min: 45 })),
      ]
        .filter(({ quote, min }) => quote.length >= min && quote.length <= 260)
        .map(({ quote }) => ({ quote, author, score }));
    })
    .sort((a, b) => b.score - a.score);

  const unique = [];
  const seen = new Set();
  testimonials.forEach((item) => {
    const key = normalizeForMatch(item.quote);
    if (!key || seen.has(key)) return;
    seen.add(key);
    unique.push(item);
  });

  return {
    reviewsCount: list.length,
    avgGlobal,
    parentCount: list.filter((item) => item.respondentType === "parent").length,
    youngCount: list.filter((item) => item.respondentType === "jeune").length,
    topCategories,
    featuredTestimonial: unique[0] || null,
    testimonials: unique.slice(0, 8),
  };
}

/** Champs d'un avis choisi pour la page d'accueil (`retourId` d'un témoignage). */
export function publicHomeRetour(id, retour) {
  return {
    id,
    retourQualitatif: String(retour?.retourQualitatif || ""),
    identite: publicAuthorName(retour?.identite),
    type: String(retour?.type || ""),
    sejour: String(retour?.sejour || ""),
    note: Number(retour?.note) || 0,
    photoUrl: String(retour?.photoUrl || ""),
  };
}
