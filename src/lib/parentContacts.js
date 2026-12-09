import { normalizeReservationStatus, reservationStatusLabel } from "@/src/lib/reservations";
import { seasonOfRecord } from "@/src/lib/seasons";

/** "06 12 34 56 78" pour un numéro français, sinon le numéro tel qu'il a été saisi. */
export function formatParentPhone(value) {
  const raw = String(value || "").trim();
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+33")) digits = "0" + digits.slice(3);
  else if (digits.startsWith("0033")) digits = "0" + digits.slice(4);
  else if (/^33\d{9}$/.test(digits)) digits = "0" + digits.slice(2);
  if (/^0\d{9}$/.test(digits)) return digits.replace(/(\d{2})(?=\d)/g, "$1 ");
  return raw;
}

function splitValues(value) {
  if (Array.isArray(value)) return value.flatMap(splitValues);
  return String(value || "").split(/[,\n;/]+/).map((item) => item.trim()).filter(Boolean);
}

function phonesOf(data) {
  const legal = data.legal || {};
  return splitValues([legal.phone, legal.phones, legal.telephone, data.phone])
    .map(formatParentPhone)
    .filter((phone) => phone.replace(/\D/g, "").length >= 6);
}

function emailsOf(data) {
  const legal = data.legal || {};
  return splitValues([legal.email, legal.emails, data.email])
    .map((email) => email.toLowerCase())
    .filter((email) => /^\S+@\S+\.\S+$/.test(email));
}

function millis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const unique = (values) => [...new Set(values.filter(Boolean))];

/**
 * Un parent par ligne, à partir de toutes les réservations (toutes saisons, annulées comprises).
 * Deux réservations avec le même téléphone ou le même email sont le même parent.
 */
export function parentContactRows(reservations) {
  const parents = [];
  const byKey = new Map();

  for (const data of reservations) {
    const legal = data.legal || {};
    const phones = phonesOf(data);
    const emails = emailsOf(data);
    const firstName = String(legal.firstName || legal.prenom || "").trim();
    const lastName = String(legal.lastName || legal.nom || "").trim();
    if (!phones.length && !emails.length && !firstName && !lastName) continue;

    const keys = [...phones.map((phone) => "t:" + phone.replace(/\D/g, "")), ...emails.map((email) => "e:" + email)];
    let parent = keys.map((key) => byKey.get(key)).find(Boolean);
    if (!parent) {
      parent = { firstName, lastName, phones: [], emails: [], relations: [], cities: [], postalCodes: [], children: [], stays: [], seasons: [], bookings: [] };
      parents.push(parent);
    }
    keys.forEach((key) => byKey.set(key, parent));

    parent.firstName ||= firstName;
    parent.lastName ||= lastName;
    parent.phones.push(...phones);
    parent.emails.push(...emails);
    const relation = legal.relation === "autre" ? legal.relationOther : legal.relation;
    parent.relations.push(relation ? String(relation).charAt(0).toUpperCase() + String(relation).slice(1) : "");
    parent.cities.push(legal.city);
    parent.postalCodes.push(legal.postalCode);
    const children = Array.isArray(data.minor?.children) ? data.minor.children : [];
    parent.children.push(...children.map((child) => [child.firstName, child.lastName].filter(Boolean).join(" ").trim()));
    const sejour = data.sejour || {};
    parent.stays.push([sejour.name || data.sejourName, sejour.startDate ? String(sejour.startDate).slice(0, 10) : ""].filter(Boolean).join(" "));
    parent.seasons.push(seasonOfRecord(data));
    parent.bookings.push({ at: millis(data.createdAt), status: normalizeReservationStatus(data.status) });
  }

  const header = ["Nom", "Prénom", "Téléphone", "Autres téléphones", "Email", "Autres emails", "Lien avec l'enfant", "Ville", "Code postal",
    "Enfants", "Séjours", "Saisons", "Réservations", "Dont confirmées", "Dernier statut", "Dernière demande"];
  const rows = parents.map((parent) => {
    const phones = unique(parent.phones);
    const emails = unique(parent.emails);
    const latest = [...parent.bookings].sort((a, b) => b.at - a.at)[0];
    return [
      parent.lastName, parent.firstName,
      phones[0] || "", phones.slice(1).join(" / "),
      emails[0] || "", emails.slice(1).join(" / "),
      unique(parent.relations).join(" / "),
      unique(parent.cities).join(" / "), unique(parent.postalCodes).join(" / "),
      unique(parent.children).join(", "),
      unique(parent.stays).join(", "),
      unique(parent.seasons).sort().join(", "),
      parent.bookings.length,
      parent.bookings.filter((booking) => booking.status === "validated").length,
      reservationStatusLabel(latest?.status),
      latest?.at ? new Date(latest.at).toLocaleDateString("fr-FR") : "",
    ];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "fr") || String(a[1]).localeCompare(String(b[1]), "fr"));

  return [header, ...rows];
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[";\n,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Télécharge le CSV des parents (séparateur « ; » et BOM, pour Excel). Renvoie le nombre de parents. */
export function downloadParentsCsv(reservations) {
  const rows = parentContactRows(reservations);
  const csv = rows.map((row) => row.map(csvCell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `parents-colocrew-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return rows.length - 1;
}
