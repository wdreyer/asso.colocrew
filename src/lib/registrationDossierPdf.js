/**
 * Dossier d'inscription ColoCrew (fiche d'inscription, fiche sanitaire, charte) d'un enfant.
 *
 * Le modèle vierge est public/documents/dossier-inscription-colocrew.pdf : on écrit par-dessus, dans ses
 * cases. Le même dessin sert au dossier simplement pré-rempli avec la réservation (le reste se complète à
 * la main) et au dossier rempli en ligne par la famille, avec ses réponses, ses signatures et la photo.
 *
 * Coordonnées en points PDF (A4 : 595,9 × 841,9, origine en bas à gauche). Une case est décrite par ses
 * bords : `x0`/`x1` à gauche et à droite, `y0`/`y1` en bas et en haut ; une valeur sur une ligne est
 * écrite sur la ligne de base du libellé de sa ligne.
 */

export const REGISTRATION_DOSSIER_TEMPLATE = "/documents/dossier-inscription-colocrew.pdf";

/** Les trois pièces du dossier, avec leurs pages, pour les déposer chacune sous son type. */
export const REGISTRATION_DOSSIER_PARTS = [
  { type: "ficheInscription", label: "Fiche d’inscription", pages: [0, 1], suffix: "fiche-inscription" },
  { type: "ficheSanitaire", label: "Fiche sanitaire", pages: [2, 3], suffix: "fiche-sanitaire" },
  { type: "charte", label: "Charte du participant", pages: [4, 5], suffix: "charte" },
];

export const DOSSIER_DISEASES = [
  { key: "rubeole", label: "Rubéole" }, { key: "varicelle", label: "Varicelle" }, { key: "angine", label: "Angine" },
  { key: "rhumatisme", label: "Rhumatisme articulaire aigu" }, { key: "scarlatine", label: "Scarlatine" },
  { key: "coqueluche", label: "Coqueluche" }, { key: "otite", label: "Otite" }, { key: "rougeole", label: "Rougeole" },
  { key: "oreillons", label: "Oreillons" },
];

export const DOSSIER_VACCINES = {
  required: [{ key: "diphterie", label: "Diphtérie" }, { key: "tetanos", label: "Tétanos" }, { key: "polio", label: "Poliomyélite" }],
  recommended: [
    { key: "coqueluche", label: "Coqueluche" }, { key: "haemophilus", label: "Haemophilus influenzae b" },
    { key: "ror", label: "Rougeole-Oreillons-Rubéole" }, { key: "hepatiteB", label: "Hépatite B" },
    { key: "pneumocoque", label: "Pneumocoque" }, { key: "bcg", label: "BCG" },
  ],
};

export const DOSSIER_EXPECTATIONS = [
  { key: "firstTime", label: "Est-ce la première fois que tu pars en séjour ?" },
  { key: "choseStay", label: "As-tu choisi ce séjour ?" },
  { key: "expects", label: "Qu’attends-tu de ce séjour ?" },
  { key: "fears", label: "As-tu des craintes pour ce séjour ?" },
  { key: "friends", label: "Viens-tu avec des ami-e-s ?" },
];

const person = () => ({ lastName: "", firstName: "", relation: "", email: "", phone: "", address: "", caf: "" });
const contact = () => ({ name: "", relation: "", phone: "", email: "" });

function text(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

/** Texte sur plusieurs lignes : on garde les retours à la ligne voulus. */
function paragraph(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).join("\n").trim();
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
  return [street, city].filter(Boolean).join(", ");
}

/** Enfants de la réservation, dans l'ordre de saisie. */
export function reservationChildren(reservation) {
  const children = reservation?.minor?.children;
  if (Array.isArray(children) && children.length) return children.filter(Boolean);
  const fallback = reservation?.child || reservation?.participant;
  return fallback ? [fallback] : [];
}

/** Réponses vides : tout ce que le dossier papier permet d'écrire. */
export function emptyDossierAnswers() {
  return {
    child: { lastName: "", firstName: "", birthDate: "", sex: "" },
    stay: { name: "", dates: "" },
    legal1: person(),
    legal2: person(),
    structure: { name: "", address: "", manager: "", phones: "", email: "" },
    pickup: [{ name: "", relation: "", phone: "" }, { name: "", relation: "", phone: "" }, { name: "", relation: "", phone: "" }],
    leaveAlone: false,
    imageRights: "",
    health: {
      doctor: "", weight: "", height: "", shoeSize: "",
      contact1: contact(), contact2: contact(),
      vaccines: {},
      treatment: "", treatmentDetails: "",
      diseases: {}, diseasesRemark: "",
      allergies: { food: "", drugs: "", asthma: "", other: "", details: "" },
      difficulties: "", devices: "",
      enuresis: "", periods: "", diet: "", dietDetails: "", pai: "", paiDetails: "",
    },
    expectations: {},
    signedOn: "",
    signatures: { legal1: "", legal2: "", minor: "" },
    photo: "",
  };
}

/** Réponses pré-remplies avec ce que la famille a déjà donné à la réservation. */
export function dossierAnswersFromReservation(reservation, childIndex = 0) {
  const child = reservationChildren(reservation)[childIndex] || {};
  const legal = reservation?.legal || {};
  const sejour = reservation?.sejour || {};
  const answers = emptyDossierAnswers();
  answers.child = {
    lastName: text(child.lastName || child.nom),
    firstName: text(child.firstName || child.prenom),
    birthDate: frenchDate(child.birthDate || child.dateNaissance),
    sex: "",
  };
  answers.stay = {
    name: text(sejour.name),
    dates: sejour.startDate && sejour.endDate ? `Du ${frenchDate(sejour.startDate)} au ${frenchDate(sejour.endDate)}` : frenchDate(sejour.startDate),
  };
  answers.legal1 = {
    lastName: text(legal.lastName),
    firstName: text(legal.firstName),
    relation: relationLabel(legal),
    email: text(legal.email),
    phone: text(legal.phone),
    // L'adresse du responsable n'est demandée que si elle diffère de celle de l'enfant.
    address: postalAddress(legal.addressDifferent ? legal : child),
    caf: text(legal.cafOrSecu),
  };
  // Le responsable légal est le premier contact d'urgence.
  answers.health.contact1 = {
    name: [answers.legal1.firstName, answers.legal1.lastName].filter(Boolean).join(" "),
    relation: answers.legal1.relation,
    phone: answers.legal1.phone,
    email: answers.legal1.email,
  };
  return answers;
}

export const fullName = (someone) => [text(someone?.firstName), text(someone?.lastName)].filter(Boolean).join(" ");

export function registrationDossierFileName(answers, suffix = "") {
  const name = [answers.child?.lastName, answers.child?.firstName].filter(Boolean).join("-")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return `${suffix ? "ColoCrew-" + suffix : "Dossier-inscription-ColoCrew"}${name ? "-" + name : ""}.pdf`;
}

function dataUrlBytes(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(String(dataUrl || ""));
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { type: match[1], bytes };
}

const PAD = 6;
const cell = (x0, x1, y0 = 0, y1 = 0) => ({ x0, x1, y0, y1 });

/**
 * @param {ArrayBuffer|Uint8Array} templateBytes  le modèle vierge
 * @param {object} answers                        réponses (emptyDossierAnswers / dossierAnswersFromReservation)
 * @returns {Promise<PDFDocument>}
 */
async function drawRegistrationDossier(templateBytes, answers) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.load(templateBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  const pages = pdf.getPages();
  const ink = rgb(0.08, 0.12, 0.45);
  const a = { ...emptyDossierAnswers(), ...answers };
  const health = { ...emptyDossierAnswers().health, ...a.health };

  // Helvetica ne connaît que l'alphabet latin : les autres caractères sont retirés plutôt que de faire échouer le PDF.
  const printable = (value) => [...String(value ?? "").normalize("NFC")].map((char) => {
    if (char === "\n" || supported.has(char.codePointAt(0))) return char;
    const base = char.normalize("NFD")[0];
    return base && supported.has(base.codePointAt(0)) ? base : "";
  }).join("");
  const widthOf = (value, size) => font.widthOfTextAtSize(value, size);

  /** Une ligne dans une case : la taille baisse jusqu'à 6 pt, puis le texte est coupé. */
  const write = (pageIndex, value, area, y, size = 9.5) => {
    let content = printable(text(value));
    if (!content || !pages[pageIndex]) return;
    const width = area.x1 - area.x0 - 2 * PAD;
    let fontSize = size;
    while (fontSize > 6 && widthOf(content, fontSize) > width) fontSize -= 0.25;
    while (content.length > 1 && widthOf(content, fontSize) > width) content = content.slice(0, -2) + "…";
    pages[pageIndex].drawText(content, { x: area.x0 + PAD, y, size: fontSize, font, color: ink });
  };

  const wrap = (content, size, width) => content.split("\n").flatMap((line) => {
    const lines = [];
    let current = "";
    for (const word of line.split(" ")) {
      const next = current ? current + " " + word : word;
      if (!current || widthOf(next, size) <= width) current = next;
      else { lines.push(current); current = word; }
    }
    lines.push(current);
    return lines;
  });

  /** Un texte libre dans une case : retour à la ligne, taille réduite jusqu'à ce qu'il tienne. */
  const writeBlock = (pageIndex, value, area, size = 9) => {
    const content = printable(paragraph(value));
    if (!content || !pages[pageIndex]) return;
    const width = area.x1 - area.x0 - 2 * PAD;
    const height = area.y1 - area.y0 - 2 * 3.5;
    let fontSize = size;
    let lines = wrap(content, fontSize, width);
    while (fontSize > 6 && lines.length * fontSize * 1.2 > height) {
      fontSize -= 0.25;
      lines = wrap(content, fontSize, width);
    }
    const leading = fontSize * 1.2;
    const fit = Math.max(1, Math.floor(height / leading));
    if (lines.length > fit) lines = [...lines.slice(0, fit - 1), lines[fit - 1] + "…"];
    // Un texte court est centré verticalement dans sa case, comme une valeur écrite à la main.
    const used = lines.length * leading;
    let y = area.y0 + 3.5 + (height + used) / 2 - fontSize * 0.95;
    for (const line of lines) {
      let content = line;
      while (content.length > 1 && widthOf(content, fontSize) > width) content = content.slice(0, -2) + "…";
      pages[pageIndex].drawText(content, { x: area.x0 + PAD, y, size: fontSize, font, color: ink });
      y -= leading;
    }
  };

  /** Réponse oui/non entourée, comme au stylo. `x` et `width` : le mot « Oui » ou « Non » du modèle. */
  const circle = (pageIndex, choice, yes, no, y) => {
    const word = choice === "oui" ? yes : choice === "non" ? no : null;
    if (!word || !pages[pageIndex]) return;
    pages[pageIndex].drawEllipse({ x: word[0] + word[1] / 2, y: y + 2.8, xScale: word[1] / 2 + 6, yScale: 7.5, borderColor: ink, borderWidth: 1.1 });
  };

  const tick = (pageIndex, centerX, centerY) => {
    const page = pages[pageIndex];
    if (!page) return;
    page.drawLine({ start: { x: centerX - 3.4, y: centerY - 3.4 }, end: { x: centerX + 3.4, y: centerY + 3.4 }, thickness: 1.4, color: ink });
    page.drawLine({ start: { x: centerX - 3.4, y: centerY + 3.4 }, end: { x: centerX + 3.4, y: centerY - 3.4 }, thickness: 1.4, color: ink });
  };

  const images = new Map();
  const image = async (dataUrl) => {
    if (images.has(dataUrl)) return images.get(dataUrl);
    const decoded = dataUrlBytes(dataUrl);
    const embedded = decoded ? await (decoded.type === "image/png" ? pdf.embedPng(decoded.bytes) : pdf.embedJpg(decoded.bytes)) : null;
    images.set(dataUrl, embedded);
    return embedded;
  };
  /** Image contenue dans une case, centrée, sans la déformer. */
  const place = async (pageIndex, dataUrl, area, { cover = false, pad = 4 } = {}) => {
    const picture = dataUrl && await image(dataUrl);
    if (!picture || !pages[pageIndex]) return;
    const width = area.x1 - area.x0 - 2 * pad;
    const height = area.y1 - area.y0 - 2 * pad;
    if (cover) pages[pageIndex].drawRectangle({ x: area.x0 + 1, y: area.y0 + 1, width: area.x1 - area.x0 - 2, height: area.y1 - area.y0 - 2, color: rgb(1, 1, 1) });
    const scale = Math.min(width / picture.width, height / picture.height);
    const drawn = { width: picture.width * scale, height: picture.height * scale };
    pages[pageIndex].drawImage(picture, {
      x: area.x0 + pad + (width - drawn.width) / 2, y: area.y0 + pad + (height - drawn.height) / 2, ...drawn,
    });
  };

  const childName = fullName(a.child);
  const signer = fullName(a.legal1);
  const signedOn = frenchDate(a.signedOn);
  const sex = { F: "Fille", M: "Garçon" }[a.child.sex] || text(a.child.sex);

  // ── Page 1 : fiche d'inscription ─────────────────────────────────────────
  const left = cell(186, 342), right = cell(420, 577), wide = cell(186, 577);
  write(0, a.child.lastName, left, 733.9);
  write(0, a.child.firstName, right, 733.9);
  write(0, a.child.birthDate, left, 706.2);
  write(0, sex, right, 706.2);
  write(0, a.stay.name, wide, 678.4);
  write(0, a.stay.dates, wide, 651.4);
  const responsibleRows = [["lastName", 566.7], ["firstName", 538.9], ["relation", 511.9], ["email", 484.2], ["phone", 456.4], ["caf", 401.7]];
  for (const [legal, column] of [[a.legal1, cell(153, 365)], [a.legal2, cell(365, 577)]]) {
    for (const [field, y] of responsibleRows) write(0, legal[field], column, y);
    // Adresse sur une ligne si elle tient, sinon sur deux lignes dans la case.
    const address = text(legal.address);
    if (address && widthOf(printable(address), 9.5) > column.x1 - column.x0 - 2 * PAD) writeBlock(0, address, { ...column, y0: 417, y1: 445 }, 8.5);
    else write(0, address, column, 429.4);
  }
  const structureRows = [["name", 344.7], ["address", 316.9], ["manager", 289.2], ["phones", 262.2], ["email", 234.4]];
  for (const [field, y] of structureRows) write(0, a.structure[field], wide, y);
  const pickupColumns = [cell(18.7, 252.7), cell(253, 414.7), cell(415, 576.7)];
  [130.7, 105.4, 80.7].forEach((y, row) => {
    const entry = a.pickup?.[row] || {};
    write(0, entry.name, pickupColumns[0], y);
    write(0, entry.relation, pickupColumns[1], y);
    write(0, entry.phone, pickupColumns[2], y);
  });
  if (a.leaveAlone) tick(0, 36.8, 56.4);

  // ── Page 2 : droit à l'image, date et signatures ─────────────────────────
  if (a.imageRights === "accept") tick(1, 36.8, 381.8);
  if (a.imageRights === "refuse") tick(1, 36.8, 354.1);
  write(1, signedOn, cell(152.3, 576.7), 179.7);
  write(1, signer, cell(152.3, 364.7), 124.9);
  write(1, fullName(a.legal2), cell(364.7, 576.7), 124.9);
  await place(1, a.signatures?.legal1, cell(152.3, 364.7, 61, 113.3));
  await place(1, a.signatures?.legal2, cell(364.7, 576.7, 61, 113.3));

  // ── Page 3 : fiche sanitaire ─────────────────────────────────────────────
  const sLeft = cell(152.3, 246.7), sMiddle = cell(297, 442.7);
  write(2, a.child.lastName, sLeft, 722.7);
  write(2, a.child.firstName, sMiddle, 722.7);
  write(2, a.child.birthDate, sLeft, 686.7);
  write(2, sex, sMiddle, 686.7);
  writeBlock(2, health.doctor, cell(152.3, 442.7, 634.6, 670.6));
  write(2, health.weight, sLeft, 614.7);
  write(2, health.height, cell(297, 392.3), 614.7);
  write(2, health.shoeSize, cell(442.7, 576.7), 614.7);
  await place(2, a.photo, cell(442.7, 576.7, 634.6, 742.6), { cover: true, pad: 3 });
  const contactName = cell(152.3, 330.7), contactRight = cell(420, 576.7);
  for (const [entry, top] of [[health.contact1, 542.7], [health.contact2, 474.4]]) {
    write(2, entry?.name, contactName, top);
    write(2, entry?.relation, contactRight, top);
    write(2, entry?.phone, contactName, top - 34.4);
    write(2, entry?.email, contactRight, top - 34.4, 8.5);
  }
  const vaccines = health.vaccines || {};
  DOSSIER_VACCINES.required.forEach((vaccine, row) => write(2, vaccines[vaccine.key], cell(141, 297), 349.2 - 24 * row));
  DOSSIER_VACCINES.recommended.forEach((vaccine, row) => write(2, vaccines[vaccine.key], cell(442.7, 576.7), 349.2 - 24 * row));
  circle(2, health.treatment, [503.4, 13.4], [546.8, 15.9], 151.9);
  writeBlock(2, health.treatmentDetails, cell(230.3, 576.7, 77.9, 139.6));

  // ── Page 4 : antécédents, allergies, renseignements, attestation ─────────
  const yes = [39.8, 151.5, 263.3, 375, 486.8], no = [94.5, 206.2, 318, 429.7, 541.5];
  DOSSIER_DISEASES.forEach((disease, index) => {
    const column = index % 5;
    circle(3, health.diseases?.[disease.key], [yes[column], 13], [no[column], 15.5], index < 5 ? 700.9 : 651.4);
  });
  writeBlock(3, health.diseasesRemark, cell(465.7, 576.7, 640.6, 675.5), 8);
  const allergies = health.allergies || {};
  circle(3, allergies.food, [109.8, 12.7], [147.7, 15.1], 585.4);
  circle(3, allergies.drugs, [283, 12.7], [320.9, 15.1], 585.4);
  circle(3, allergies.asthma, [411.5, 12.7], [449.4, 15.1], 585.4);
  writeBlock(3, allergies.other, cell(520.7, 576.7, 569.9, 604.6), 8);
  writeBlock(3, allergies.details, cell(174.7, 576.7, 506.3, 569.9));
  writeBlock(3, health.difficulties, cell(18.7, 576.7, 374.9, 433.6));
  writeBlock(3, health.devices, cell(18.7, 576.7, 312.9, 350.9));
  circle(3, health.enuresis, [215.6, 13.4], [264.7, 15.9], 292.9);
  circle(3, health.periods, [469.8, 13.4], [535.7, 15.9], 292.9);
  circle(3, health.diet, [215.6, 13.4], [264.7, 15.9], 259.2);
  writeBlock(3, health.dietDetails, cell(442.7, 576.7, 244.6, 278.9), 8.5);
  circle(3, health.pai, [215.6, 13.4], [264.7, 15.9], 221.7);
  writeBlock(3, health.paiDetails, cell(442.7, 576.7, 203.9, 244.6), 8.5);
  write(3, signer, cell(94, 420), 182.5, 10);
  write(3, signedOn, cell(40, 200), 93.4, 10);
  await place(3, a.signatures?.legal1, cell(448, 577, 62, 112));

  // ── Pages 5 et 6 : charte ─────────────────────────────────────────────────
  write(4, a.child.lastName, cell(79, 303), 752.7);
  write(4, a.child.firstName, cell(361, 586), 752.7);
  const expectations = a.expectations || {};
  DOSSIER_EXPECTATIONS.forEach((question, row) => writeBlock(5, expectations[question.key], cell(196.7, 576.7, 572.9 - 48 * row, 620.9 - 48 * row)));
  const charter = cell(196.7, 576.7);
  write(5, signedOn, charter, 337.2);
  write(5, childName, charter, 289.2);
  await place(5, a.signatures?.minor, cell(196.7, 576.7, 220, 267.9));
  write(5, signer, charter, 193.2);
  await place(5, a.signatures?.legal1, cell(196.7, 576.7, 124, 171.9));

  pdf.setTitle(`Dossier d'inscription ColoCrew${childName ? " - " + printable(childName) : ""}`);
  return pdf;
}

/** Le dossier complet (6 pages). */
export async function buildRegistrationDossierPdf(templateBytes, answers) {
  return (await drawRegistrationDossier(templateBytes, answers)).save();
}

/** Le dossier coupé en ses trois pièces (fiche d'inscription, fiche sanitaire, charte). */
export async function buildRegistrationDossierParts(templateBytes, answers) {
  const { PDFDocument } = await import("pdf-lib");
  const full = await drawRegistrationDossier(templateBytes, answers);
  return Promise.all(REGISTRATION_DOSSIER_PARTS.map(async (part) => {
    const document = await PDFDocument.create();
    (await document.copyPages(full, part.pages)).forEach((page) => document.addPage(page));
    document.setTitle(`${part.label} ColoCrew${fullName(answers.child) ? " - " + fullName(answers.child) : ""}`);
    return { ...part, bytes: await document.save(), fileName: registrationDossierFileName(answers, part.suffix) };
  }));
}

export async function loadRegistrationDossierTemplate() {
  const response = await fetch(REGISTRATION_DOSSIER_TEMPLATE);
  if (!response.ok) throw new Error("Le modèle du dossier d’inscription est introuvable.");
  return response.arrayBuffer();
}

export function saveBytes(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Côté navigateur : remplit le dossier (réponses données, ou seulement la réservation) et le télécharge. */
export async function downloadRegistrationDossier(reservation, childIndex = 0, answers = null) {
  const filled = answers || dossierAnswersFromReservation(reservation, childIndex);
  const bytes = await buildRegistrationDossierPdf(await loadRegistrationDossierTemplate(), filled);
  saveBytes(bytes, registrationDossierFileName(filled));
}
