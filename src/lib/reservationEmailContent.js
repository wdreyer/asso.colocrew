export const CAF_EMAIL_SLOT = "<!-- reservation-caf -->";

export const CAF_EMAIL_TEXT = "Si votre quotient familial est inférieur à 950 €, vous pourriez bénéficier d’une aide pour ce séjour, selon les conditions de votre CAF. Transmettez-nous les informations manquantes, dont votre numéro d’allocataire CAF si nécessaire, pour que nous puissions vérifier vos droits.";

export function escapeEmailHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function cafEmailBlock(url) {
  const button = "Compléter mes informations CAF";
  const style = "display:inline-block;padding:8px 12px;border-radius:8px;background:#166534;color:#fff;font-weight:bold;text-decoration:none;";
  const action = url
    ? '<a style="' + style + '" href="' + escapeEmailHtml(url) + '">' + button + '</a>'
    : '<span style="' + style + '">' + button + '</span>';
  return '<div style="border:1px solid #cfe8dc;border-radius:10px;padding:14px;margin:12px 0;background:#f4fbf7;">'
    + '<h2 style="margin:0 0 6px;font-size:15px;color:#166534;">Aide CAF</h2>'
    + '<p style="font-size:14px;line-height:1.55;margin:0 0 10px;">' + CAF_EMAIL_TEXT + '</p>'
    + action + '</div>';
}

function plainEmailHtml(body) {
  return (body || "").split("\n").map((line) => {
    const trimmed = line.trim();
    if (/^https?:\/\/\S+$/.test(trimmed)) {
      return '<div style="text-align:center;margin:8px 0 18px;">'
        + '<a href="' + escapeEmailHtml(trimmed) + '" style="display:inline-block;background:#B8336A;color:#fff;padding:14px 32px;text-decoration:none;border-radius:100px;font-weight:700;font-size:14px;letter-spacing:0.02em;box-shadow:0 4px 14px rgba(184,51,106,0.35);">Procéder au paiement →</a></div>';
    }
    return trimmed === ""
      ? '<p style="margin:0 0 10px;">&nbsp;</p>'
      : '<p style="margin:0 0 10px;font-size:14px;color:#1e1535;line-height:1.7;">' + escapeEmailHtml(line) + '</p>';
  }).join("");
}

export function renderReservationEmailContent({ body, bodyHtml, includeCaf, cafUrl }) {
  const content = bodyHtml || plainEmailHtml(body);
  const cafBlock = includeCaf ? cafEmailBlock(cafUrl) : "";
  if (content.includes(CAF_EMAIL_SLOT)) {
    return content.replace(CAF_EMAIL_SLOT, () => cafBlock).replaceAll(CAF_EMAIL_SLOT, "");
  }
  return content + cafBlock;
}
