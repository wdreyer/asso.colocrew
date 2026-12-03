// Lecture des noms de polices PDF ("ABCDEF+Arial-BoldItalicMT") et choix d'équivalents libres.

const SUBSET_PREFIX = /^[A-Z]{6}\+/;

// Ordre important : les variantes composées avant les mots simples.
const WEIGHT_WORDS = [
  [/(extra|ultra)\s*light/i, 200],
  [/(semi|demi)\s*bold/i, 600],
  [/(extra|ultra)\s*bold/i, 800],
  [/thin|hairline/i, 100],
  [/light/i, 300],
  [/medium/i, 500],
  [/black|heavy/i, 900],
  [/bold/i, 700],
];

const STYLE_SUFFIX = /^(.*?)((?:Semi|Demi|Extra|Ultra)?(?:Bold|Light|Medium|Black|Heavy|Thin|Italic|Oblique|Regular|Book|Roman)+(?:MT|PS|PSMT)?)$/;

// Polices propriétaires courantes → équivalent disponible sur Google Fonts.
// Arimo, Tinos, Cousine, Carlito, Caladea et Gelasio ont les mêmes largeurs que l'original.
const ALIASES = {
  "arial": "Arimo",
  "arial mt": "Arimo",
  "helvetica": "Arimo",
  "helvetica neue": "Arimo",
  "liberation sans": "Arimo",
  "arial narrow": "Archivo Narrow",
  "times": "Tinos",
  "times new roman": "Tinos",
  "times roman": "Tinos",
  "liberation serif": "Tinos",
  "courier": "Cousine",
  "courier new": "Cousine",
  "liberation mono": "Cousine",
  "calibri": "Carlito",
  "calibri light": "Carlito",
  "cambria": "Caladea",
  "georgia": "Gelasio",
  "palatino": "Gelasio",
  "palatino linotype": "Gelasio",
  "book antiqua": "Gelasio",
  "garamond": "EB Garamond",
  "segoe ui": "Open Sans",
  "verdana": "Noto Sans",
  "tahoma": "Noto Sans",
  "trebuchet": "Fira Sans",
  "trebuchet ms": "Fira Sans",
  "century gothic": "Questrial",
  "gill sans": "Lato",
  "gill sans mt": "Lato",
  "futura": "Jost",
  "avenir": "Nunito Sans",
  "avenir next": "Nunito Sans",
  "franklin gothic": "Libre Franklin",
  "myriad": "PT Sans",
  "myriad pro": "PT Sans",
  "sf pro": "Inter",
  "sf pro text": "Inter",
  "sf pro display": "Inter",
  "aptos": "Inter",
  "symbol": null,
  "zapf dingbats": null,
  "wingdings": null,
};

// Les 14 polices standard du format PDF, disponibles sans intégration.
const STANDARD_14 = {
  "Helvetica": "Helvetica",
  "Helvetica-Bold": "HelveticaBold",
  "Helvetica-Oblique": "HelveticaOblique",
  "Helvetica-BoldOblique": "HelveticaBoldOblique",
  "Times-Roman": "TimesRoman",
  "Times-Bold": "TimesRomanBold",
  "Times-Italic": "TimesRomanItalic",
  "Times-BoldItalic": "TimesRomanBoldItalic",
  "Courier": "Courier",
  "Courier-Bold": "CourierBold",
  "Courier-Oblique": "CourierOblique",
  "Courier-BoldOblique": "CourierBoldOblique",
};

export function normalizeFamily(family) {
  return (family || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function parseFontName(rawName, hints = {}) {
  const postscript = (rawName || "").replace(SUBSET_PREFIX, "").trim();
  let family = postscript;
  let style = "";
  const split = postscript.match(/^(.*?)[-,](.*)$/);
  if (split) {
    family = split[1];
    style = split[2];
  } else {
    const suffix = postscript.match(STYLE_SUFFIX);
    if (suffix && suffix[1]) {
      family = suffix[1];
      style = suffix[2];
    }
  }
  family = family
    .replace(/(PSMT|MT|PS)$/, "")
    .replace(/(Std|Pro|LT)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "Police";

  let weight = 400;
  for (const [pattern, value] of WEIGHT_WORDS) {
    if (pattern.test(style)) { weight = value; break; }
  }
  if (hints.black) weight = Math.max(weight, 900);
  else if (hints.bold && weight < 600) weight = 700;
  const italic = /italic|oblique/i.test(style) || /It$/.test(style) || Boolean(hints.italic);
  const key = normalizeFamily(family);
  const serif = Boolean(hints.serif) || /times|serif|garamond|georgia|cambria|palatino|antiqua|roman/i.test(postscript);
  const mono = Boolean(hints.mono) || /courier|mono|consol/i.test(postscript);
  return {
    postscript,
    family,
    weight,
    italic,
    serif: serif && !/sans/i.test(postscript),
    mono,
    standardName: STANDARD_14[postscript] || null,
    symbolic: key in ALIASES && ALIASES[key] === null,
  };
}

// Familles Google Fonts à essayer, de la plus fidèle à la plus générique.
export function googleCandidates(parsed) {
  const key = normalizeFamily(parsed.family);
  const list = [];
  if (key in ALIASES) {
    if (ALIASES[key]) list.push(ALIASES[key]);
  } else if (/^[A-Za-z0-9 ]{1,60}$/.test(parsed.family)) {
    list.push(parsed.family);
  }
  list.push(parsed.mono ? "Cousine" : parsed.serif ? "Tinos" : "Arimo");
  return [...new Set(list)];
}

export function weightLabel(weight) {
  return {
    100: "Thin", 200: "ExtraLight", 300: "Light", 400: "", 500: "Medium",
    600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black",
  }[weight] ?? String(weight);
}

export function describeFont(family, weight, italic) {
  return [family, weightLabel(weight), italic ? "Italic" : ""].filter(Boolean).join(" ");
}
