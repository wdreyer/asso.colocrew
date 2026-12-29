// HTML rédigé dans le dashboard : les polices sont hébergées sur le site (app/fonts/fonts.js),
// on retire donc tout chargement depuis Google Fonts et on pointe leurs noms vers nos polices.
const GOOGLE_FONTS = "https?:\\/\\/fonts\\.(?:googleapis|gstatic)\\.com";
const FONT_IMPORT = new RegExp(`@import\\s+(?:url\\()?\\s*['"]?${GOOGLE_FONTS}[^'")\\s]*['"]?\\s*\\)?[^;]*;?`, "gi");
const FONT_LINK = new RegExp(`<link\\b[^>]*${GOOGLE_FONTS}[^>]*>`, "gi");
const FONT_VARIABLES = { "Baloo 2": "var(--font-baloo)", Manrope: "var(--font-manrope)" };
const QUOTED_NAME = /(['"]|&quot;|&#39;)(Baloo 2|Manrope)\1/g;
const BARE_NAME = /(font(?:-family)?\s*:[^;"}<]*?)\b(Manrope)\b/g;

// Les photos collées depuis la médiathèque pointent vers l'original Firebase (souvent 2 Mo) :
// on les fait passer par l'optimiseur d'images de Next.js, à la taille de l'écran.
const STORAGE_IMG = /<img\b([^>]*?)\ssrc="(https:\/\/firebasestorage\.googleapis\.com\/[^"]+)"([^>]*)>/gi;
const IMAGE_WIDTHS = [640, 828, 1080];

function optimizedUrl(src, width) {
  const url = src.replace(/&amp;/g, "&");
  return `/_next/image?url=${encodeURIComponent(url)}&amp;w=${width}&amp;q=75`;
}

function optimizeImage(tag, before, src, after) {
  const attributes = before + after;
  if (/\ssrcset=/i.test(attributes)) return tag;
  const srcset = IMAGE_WIDTHS.map((width) => `${optimizedUrl(src, width)} ${width}w`).join(", ");
  const lazy = /\sloading=/i.test(attributes) ? "" : ` loading="lazy"`;
  return `<img${before} src="${optimizedUrl(src, 1080)}" srcset="${srcset}" sizes="(max-width: 860px) 100vw, 860px" decoding="async"${lazy}${after}>`;
}

export function cleanCmsHtml(html) {
  return String(html || "")
    .replace(FONT_IMPORT, "")
    .replace(FONT_LINK, "")
    .replace(QUOTED_NAME, (_, __, name) => FONT_VARIABLES[name])
    .replace(BARE_NAME, (_, before, name) => before + FONT_VARIABLES[name])
    .replace(STORAGE_IMG, optimizeImage);
}
