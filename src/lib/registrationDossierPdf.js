/**
 * Dossier d'inscription ColoCrew (fiche d'inscription, fiche sanitaire, charte) pré-rempli pour un enfant
 * d'une réservation. Le modèle vierge est public/documents/dossier-inscription-colocrew.pdf : on écrit
 * par-dessus, dans ses cases, ce que la famille a déjà donné à la réservation. Le reste (sexe, santé,
 * vaccins, signatures…) reste à compléter à la main.
 *
 * Coordonnées en points PDF (A4 : 595,9 × 841,9, origine en bas à gauche) ; `y` est la ligne de base du
 * libellé de la case, `x`/`width` l'intérieur de la case.
 */

export const REGISTRATION_DOSSIER_TEMPLATE = "/documents/dossier-inscription-colocrew.pdf";

const PAD = 6;
const box = (left, right) => ({ x: left + PAD, width: right - left - 2 * PAD });

// Page 1 — fiche d'inscription
const P1_VALUE_LEFT = box(187, 344);
const P1_VALUE_RIGHT = box(422, 580);
const P1_VALUE_WIDE = box(187, 580);
const P1_RESPONSIBLE_1 = box(153, 367);
// Page 2 — signatures
const P2_RESPONSIBLE_1 = box(153, 367);
// Page 3 — fiche sanitaire
const P3_LEFT = box(153, 249);
const P3_MIDDLE = box(299, 445);
const P3_CONTACT = box(153, 332);
const P3_CONTACT_RIGHT = box(422, 580);
// Page 5 et 6 — charte
const P5_NAME = box(85, 297);
const P5_FIRST_NAME = box(367, 580);
const P6_VALUE = box(197, 580);

function text(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function frenchDate(value) {
  const day = String(value || "").slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text(value);
}

function relationLabel(legal) {
  if (legal.relation === "autre") return text(legal.relationOther) || "Autre";
  const relation = text(legal.relation);
  return relation ? relation[0].toUpperCase() + relation.slice(1) : "";
}

function postalAddress(source) {
  const street = text(source?.address);
  const city = [text(source?.postalCode), text(source?.city)].filter(Boolean).join(" ");
  return [street, city].filter(Boolean);
}

/** Enfants de la réservation, dans l'ordre de saisie. */
export function reservationChildren(reservation) {
  const children = reservation?.minor?.children;
  if (Array.isArray(children) && children.length) return children.filter(Boolean);
  const fallback = reservation?.child || reservation?.participant;
  return fallback ? [fallback] : [];
}

/** Ce qui est écrit dans le dossier d'un enfant : tout vient de la réservation. */
export function registrationDossierValues(reservation, childIndex = 0) {
  const child = reservationChildren(reservation)[childIndex] || {};
  const legal = reservation?.legal || {};
  const sejour = reservation?.sejour || {};
  const childLastName = text(child.lastName || child.nom);
  const childFirstName = text(child.firstName || child.prenom);
  const legalName = [text(legal.firstName), text(legal.lastName)].filter(Boolean).join(" ");
  const dates = sejour.startDate && sejour.endDate
    ? `Du ${frenchDate(sejour.startDate)} au ${frenchDate(sejour.endDate)}`
    : frenchDate(sejour.startDate);
  return {
    childLastName,
    childFirstName,
    childName: [childFirstName, childLastName].filter(Boolean).join(" "),
    birthDate: frenchDate(child.birthDate || child.dateNaissance),
    sejourName: text(sejour.name),
    sejourDates: dates,
    legalLastName: text(legal.lastName),
    legalFirstName: text(legal.firstName),
    legalName,
    relation: relationLabel(legal),
    email: text(legal.email),
    phone: text(legal.phone),
    // L'adresse du responsable n'est demandée que si elle diffère de celle de l'enfant.
    address: postalAddress(legal.addressDifferent ? legal : child),
    cafNumber: text(legal.cafOrSecu),
  };
}

export function registrationDossierFileName(values) {
  const name = [values.childLastName, values.childFirstName].filter(Boolean).join("-")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return `Dossier-inscription-ColoCrew${name ? "-" + name : ""}.pdf`;
}

/**
 * @param {ArrayBuffer|Uint8Array} templateBytes  le modèle vierge
 * @param {object} reservation                    document de réservation (minor, legal, sejour)
 * @param {number} childIndex                     enfant de la réservation
 * @returns {Promise<Uint8Array>}
 */
export async function buildRegistrationDossierPdf(templateBytes, reservation, childIndex = 0) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.load(templateBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  const pages = pdf.getPages();
  const values = registrationDossierValues(reservation, childIndex);
  const ink = rgb(0.08, 0.12, 0.45);

  // Helvetica ne connaît que l'alphabet latin : les autres caractères sont retirés plutôt que de faire échouer le PDF.
  const printable = (value) => [...text(value).normalize("NFC")].map((char) => {
    if (supported.has(char.codePointAt(0))) return char;
    const base = char.normalize("NFD")[0];
    return base && supported.has(base.codePointAt(0)) ? base : "";
  }).join("");

  const write = (pageIndex, value, area, y, size = 9.5) => {
    let content = printable(value);
    if (!content || !pages[pageIndex]) return;
    let fontSize = size;
    while (fontSize > 6 && font.widthOfTextAtSize(content, fontSize) > area.width) fontSize -= 0.25;
    while (content.length > 1 && font.widthOfTextAtSize(content, fontSize) > area.width) content = content.slice(0, -2) + "…";
    pages[pageIndex].drawText(content, { x: area.x, y, size: fontSize, font, color: ink });
  };

  // Fiche d'inscription
  write(0, values.childLastName, P1_VALUE_LEFT, 733.9);
  write(0, values.childFirstName, P1_VALUE_RIGHT, 733.9);
  write(0, values.birthDate, P1_VALUE_LEFT, 706.2);
  write(0, values.sejourName, P1_VALUE_WIDE, 678.4);
  write(0, values.sejourDates, P1_VALUE_WIDE, 651.4);
  write(0, values.legalLastName, P1_RESPONSIBLE_1, 566.7);
  write(0, values.legalFirstName, P1_RESPONSIBLE_1, 538.9);
  write(0, values.relation, P1_RESPONSIBLE_1, 511.9);
  write(0, values.email, P1_RESPONSIBLE_1, 484.2);
  write(0, values.phone, P1_RESPONSIBLE_1, 456.4);
  // Adresse sur une ligne si elle tient, sinon rue et ville sur deux lignes.
  const oneLine = values.address.join(", ");
  if (values.address.length < 2 || font.widthOfTextAtSize(printable(oneLine), 9.5) <= P1_RESPONSIBLE_1.width) {
    write(0, oneLine, P1_RESPONSIBLE_1, 429.4);
  } else {
    write(0, values.address[0], P1_RESPONSIBLE_1, 434.4, 8.5);
    write(0, values.address[1], P1_RESPONSIBLE_1, 424, 8.5);
  }
  write(0, values.cafNumber, P1_RESPONSIBLE_1, 401.7);
  write(1, values.legalName, P2_RESPONSIBLE_1, 124.9);

  // Fiche sanitaire : le responsable légal est le premier contact d'urgence.
  write(2, values.childLastName, P3_LEFT, 722.7);
  write(2, values.childFirstName, P3_MIDDLE, 722.7);
  write(2, values.birthDate, P3_LEFT, 686.7);
  write(2, values.legalName, P3_CONTACT, 542.7);
  write(2, values.relation, P3_CONTACT_RIGHT, 542.7);
  write(2, values.phone, P3_CONTACT, 508.2);
  write(2, values.email, P3_CONTACT_RIGHT, 508.2, 8.5);
  write(3, values.legalName, { x: 100, width: 320 }, 182.5, 10);

  // Charte du participant
  write(4, values.childLastName, P5_NAME, 752.7);
  write(4, values.childFirstName, P5_FIRST_NAME, 752.7);
  write(5, values.childName, P6_VALUE, 289.2);
  write(5, values.legalName, P6_VALUE, 193.2);

  pdf.setTitle(`Dossier d'inscription ColoCrew${values.childName ? " - " + printable(values.childName) : ""}`);
  return pdf.save();
}

/** Côté navigateur : charge le modèle, remplit le dossier et le télécharge. */
export async function downloadRegistrationDossier(reservation, childIndex = 0) {
  const response = await fetch(REGISTRATION_DOSSIER_TEMPLATE);
  if (!response.ok) throw new Error("Le modèle du dossier d’inscription est introuvable.");
  const bytes = await buildRegistrationDossierPdf(await response.arrayBuffer(), reservation, childIndex);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = registrationDossierFileName(registrationDossierValues(reservation, childIndex));
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
