// Récupère une police Google Fonts au format TTF pour l'éditeur PDF (/editpdf).
// Le navigateur ne peut pas obtenir de TTF directement (Google sert du WOFF2 aux navigateurs),
// et pdf-lib a besoin d'un TTF/OTF pour intégrer la police dans le PDF exporté.

const FAMILY_PATTERN = /^[A-Za-z0-9 ]{1,60}$/;
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const MAX_FONT_BYTES = 8 * 1024 * 1024;

function weightCandidates(weight) {
  // Le poids demandé d'abord, puis les plus proches (en privilégiant le plus gras à distance égale).
  return [...WEIGHTS].sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || b - a);
}

async function findFontUrl(family, weight, italic) {
  const variants = [];
  for (const ital of italic ? [1, 0] : [0]) {
    for (const w of weightCandidates(weight)) variants.push({ ital, w });
  }
  for (const { ital, w } of variants) {
    const url = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(family) + ":ital,wght@" + ital + "," + w;
    // Sans User-Agent de navigateur, Google renvoie des URLs TTF.
    const response = await fetch(url, { headers: { "User-Agent": "pdf-editor" }, next: { revalidate: 86400 } });
    if (!response.ok) continue;
    const css = await response.text();
    const match = css.match(/src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('(truetype|opentype)'\)/);
    if (!match) continue;
    const fontUrl = new URL(match[1]);
    // Les familles inconnues sont servies via /l/font?kit=… avec une police générique : on les refuse.
    if (fontUrl.hostname !== "fonts.gstatic.com" || !fontUrl.pathname.startsWith("/s/")) return null;
    return { url: fontUrl.toString(), weight: w, italic: ital === 1 };
  }
  return null;
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const family = (params.get("family") || "").trim();
  const weight = Number(params.get("weight") || 400);
  const italic = params.get("italic") === "1";
  if (!FAMILY_PATTERN.test(family) || !WEIGHTS.includes(weight)) {
    return Response.json({ error: "Paramètres de police invalides." }, { status: 400 });
  }
  try {
    const found = await findFontUrl(family, weight, italic);
    if (!found) return Response.json({ error: "Police introuvable sur Google Fonts." }, { status: 404 });
    const response = await fetch(found.url, { next: { revalidate: 86400 } });
    if (!response.ok) return Response.json({ error: "Téléchargement de la police impossible." }, { status: 502 });
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_FONT_BYTES) return Response.json({ error: "Police trop volumineuse." }, { status: 502 });
    return new Response(bytes, {
      headers: {
        "Content-Type": "font/ttf",
        "Cache-Control": "public, max-age=604800, immutable",
        "X-Font-Family": family,
        "X-Font-Weight": String(found.weight),
        "X-Font-Italic": found.italic ? "1" : "0",
      },
    });
  } catch {
    return Response.json({ error: "Google Fonts est injoignable." }, { status: 502 });
  }
}
