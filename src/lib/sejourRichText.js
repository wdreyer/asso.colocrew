// Mise en forme des textes de séjour saisis dans le dashboard.
// Le texte est écrit « à la main » : une ligne = une idée, "- " pour une puce,
// et souvent un emoji en début de ligne. On le découpe en blocs lisibles
// plutôt que de le passer au markdown, qui recolle les lignes entre elles.

const EMOJI_START = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍|\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*[:·-]?\s*/u;
const LIST_LINE = /^\s*(?:[-–•▪◦]|\*(?!\*))\s+(.*)$/;
const LEAD_MAX_LENGTH = 160;

function normalize(raw) {
  return String(raw || "")
    .replace(/\/p\s*(.*?)\s*\/p/g, "\n\n$1\n\n")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "");
}

function splitEmoji(text) {
  const match = String(text || "").match(EMOJI_START);
  if (!match) return { emoji: "", text: String(text || "").trim() };
  const rest = text.slice(match[0].length).trim();
  if (!rest) return { emoji: "", text: String(text || "").trim() };
  return { emoji: match[1], text: rest };
}

// Une liste dont toutes les puces portent le même emoji (👉 👉 👉) se lit mieux
// avec des puces classiques.
function tidyList(items) {
  const markers = new Set(items.map((item) => item.marker));
  if (items.length > 1 && markers.size === 1) return items.map((item) => ({ ...item, marker: "" }));
  return items;
}

export function parseSejourText(raw) {
  const lines = normalize(raw).split("\n");
  const blocks = [];
  let list = null;
  let emojiRun = [];

  const flushList = () => {
    if (list?.length) blocks.push({ type: "list", items: tidyList(list) });
    list = null;
  };
  const flushEmojiRun = () => {
    if (emojiRun.length >= 2) {
      flushList();
      blocks.push({ type: "list", items: tidyList(emojiRun.map(({ emoji, text }) => ({ marker: emoji, text }))) });
    } else if (emojiRun.length === 1) {
      flushList();
      blocks.push({ type: "p", text: emojiRun[0].line });
    }
    emojiRun = [];
  };

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushEmojiRun();
      flushList();
      return;
    }

    const listMatch = trimmed.match(LIST_LINE);
    if (listMatch) {
      flushEmojiRun();
      const { emoji, text } = splitEmoji(listMatch[1]);
      if (!text) return;
      list = list || [];
      list.push({ marker: emoji, text });
      return;
    }

    flushList();
    const { emoji, text } = splitEmoji(trimmed);
    if (emoji) {
      const isFirst = blocks.length === 0 && emojiRun.length === 0;
      if (isFirst && text.length <= LEAD_MAX_LENGTH) {
        blocks.push({ type: "lead", emoji, text });
        return;
      }
      emojiRun.push({ emoji, text, line: trimmed });
      return;
    }

    flushEmojiRun();
    blocks.push({ type: "p", text: trimmed });
  });

  flushEmojiRun();
  flushList();

  // Une accroche seule (pas de suite) n'est qu'un paragraphe.
  if (blocks.length === 1 && blocks[0].type === "lead") {
    const { emoji, text } = blocks[0];
    return [{ type: "p", text: `${emoji} ${text}` }];
  }
  return blocks;
}

// Mise en forme dans une ligne : **gras**, [lien](url), emails et téléphones cliquables.
const INLINE = /(\*\*([^*]+)\*\*|__([^_]+)__|\[([^\]]+)\]\(([^)\s]+)\)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|(\b0[1-9](?:[ .]?\d{2}){4}\b))/g;

export function parseInline(text) {
  const value = String(text || "");
  const parts = [];
  let last = 0;
  for (const match of value.matchAll(INLINE)) {
    if (match.index > last) parts.push({ type: "text", text: value.slice(last, match.index) });
    if (match[2] || match[3]) parts.push({ type: "strong", text: match[2] || match[3], children: parseInline(match[2] || match[3]) });
    else if (match[4]) parts.push({ type: "link", text: match[4], href: match[5] });
    else if (match[6]) parts.push({ type: "link", text: match[6], href: `mailto:${match[6]}` });
    else if (match[7]) parts.push({ type: "link", text: match[7], href: `tel:${match[7].replace(/\D/g, "")}` });
    last = match.index + match[0].length;
  }
  if (last < value.length) parts.push({ type: "text", text: value.slice(last) });
  return parts;
}

// Libellé court d'une section pour le menu de la page, déduit des titres de ses
// sous-sections : « Hébergement » + « Restauration » → « Hébergement & repas ».
const TOPICS = [
  [/h[ée]bergement|logement|chambre/i, "Hébergement"],
  [/restauration|repas|cuisine|alimentation/i, "Repas"],
  [/encadrement|p[ée]dagogie|s[ée]curit[ée]|[ée]quipe d.?anim/i, "Encadrement"],
  [/transport|voyage|trajet|d[ée]parts?\b/i, "Transport"],
  [/tarif|prix|financement|\baides?\b/i, "Tarif"],
];

function topicOf(title) {
  const found = TOPICS.find(([pattern]) => pattern.test(String(title || "")));
  return found ? found[1] : null;
}

export function sectionLabel(subSections, fallback = "Infos") {
  const titles = (subSections || []).map((sub) => String(sub?.title || "").trim()).filter(Boolean);
  if (!titles.length) return fallback;
  const others = titles.filter((title) => !topicOf(title));
  const parts = [];
  titles.forEach((title) => {
    const topic = topicOf(title);
    const part = topic || (others.length >= 2 ? "Activités" : title);
    if (!parts.includes(part)) parts.push(part);
  });
  const [first, second] = parts;
  if (!second) return first;
  return `${first} & ${second.charAt(0).toLowerCase()}${second.slice(1)}`;
}

export function hasSubSectionContent(sub) {
  return Boolean(String(sub?.title || "").trim() || String(sub?.text || "").trim() || String(sub?.imageSrc || "").trim());
}
