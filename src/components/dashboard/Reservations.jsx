"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import ReservationWhatsAppActions from "@/src/components/dashboard/ReservationWhatsAppActions";
import { whatsappPhone } from "@/src/lib/reservationWhatsApp";
import ReservationHistory, { activityRef, operatorActivity } from "@/src/components/dashboard/ReservationHistory";
import ReservationPayments from "@/src/components/dashboard/ReservationPayments";
import { dashboardFetch } from "@/src/lib/dashboardFetch";
import { useAuth } from "@/src/contexts/AuthContext";
import Badge from "@/src/components/dashboard/ui/Badge";
import DataTable from "@/src/components/dashboard/ui/DataTable";
import { useToast } from "@/src/contexts/ToastContext";
import { db } from "@/src/lib/firebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { siblingDiscountFactor } from "@/src/lib/pricing";
import { CAF_EMAIL_TEXT, CAF_EMAIL_SLOT, escapeEmailHtml, renderReservationEmailContent } from "@/src/lib/reservationEmailContent";
import { describePromoCode } from "@/src/lib/promoCodes";
import { downloadParentsCsv } from "@/src/lib/parentContacts";
import { downloadRegistrationDossier, reservationChildren } from "@/src/lib/registrationDossierPdf";
import { DETAILED_REASONS, DISCOUNT_REASONS, FUNDER_KINDS, cafFieldsNeeded, calculateReservationQuote, discountLabel, funderLabel, quoteEmailVersion, quoteVersion, readFunders, readReservationQuote } from "@/src/lib/reservationQuote";
import { FAMILY_FUNDER, reservationMoney } from "@/src/lib/reservationMoney";
import { isArchivedRecord, seasonOfRecord, useSeasons } from "@/src/lib/seasons";
import { formatDateRange, useSessionCatalog } from "@/src/lib/sessions";
import {
  RESERVATION_STATUS_META,
  canTransition,
  computeSessionOccupancy,
  legacyWeekOf,
  matchReservationTransports,
  normalizeReservationStatus,
  reservationSessionId,
  reservationTransports,
  sessionFillState,
} from "@/src/lib/reservations";
import {
  CANCEL_REASONS,
  REQUEST_STAGES,
  REQUEST_STAGE_ORDER,
  followUpLabel,
  relativeDays,
  requestFollowUp,
  requestPriority,
} from "@/src/lib/reservationCrm";

/* ── Constants ─────────────────────────────────────────────────────────── */

const STATUS_LABEL = Object.fromEntries(Object.entries(RESERVATION_STATUS_META).map(([key, meta]) => [key, meta.short]));
const STATUS_BADGE = Object.fromEntries(Object.entries(RESERVATION_STATUS_META).map(([key, meta]) => [key, meta.badge]));
const STATUS_ORDER = ["pending", "validated", "waitlist", "cancelled"];
const STAGE_QUAI_RDV = "Rendez-vous sur le quai — l’animateur·ice vous contactera";

const EMAIL_TEMPLATES = [
  {
    key: "suite_reservation",
    label: "Devis et suite de la réservation",
    subject: (_n, sejour) =>
      `ColoCrew — Votre réservation "${sejour}"`,
    body: () => "",
  },
  {
    key: "payment_failed",
    label: "Paiement CB échoué",
    subject: (_n, sejour) =>
      `ColoCrew — Paiement par carte échoué pour votre réservation "${sejour}"`,
    body: () => "",
  },
  {
    key: "follow_up",
    label: "Relance",
    statuses: ["pending", "waitlist"],
    subject: (_name, stay) => `ColoCrew — Des nouvelles de votre réservation « ${stay} »`,
    body: (name, stay, ref) => `Bonjour ${name},\n\nNous revenons vers vous au sujet de votre demande pour « ${stay} » (réf. ${ref}). Pouvez-vous nous dire si vous souhaitez poursuivre l’inscription ? Nous sommes disponibles si vous avez des questions.\n\nL’équipe ColoCrew`,
  },
  {
    key: "confirmed",
    label: "Confirmation",
    statuses: ["validated"],
    subject: (_name, stay) => `ColoCrew — Réservation confirmée pour « ${stay} »`,
    body: (name, stay, ref) => `Bonjour ${name},\n\nVotre réservation pour « ${stay} » est confirmée (réf. ${ref}). À bientôt !\n\nL’équipe ColoCrew`,
  },
  {
    key: "waitlist",
    label: "Liste d’attente",
    statuses: ["waitlist"],
    subject: (_name, stay) => `ColoCrew — Liste d’attente pour « ${stay} »`,
    body: (name, stay, ref) => `Bonjour ${name},\n\nVotre demande pour « ${stay} » est sur liste d’attente (réf. ${ref}). Nous vous recontacterons si une place se libère.\n\nL’équipe ColoCrew`,
  },
  {
    key: "cancelled",
    label: "Annulation",
    statuses: ["cancelled"],
    subject: (_name, stay) => `ColoCrew — Annulation de votre réservation « ${stay} »`,
    body: (name, stay, ref) => `Bonjour ${name},\n\nNous vous confirmons l’annulation de votre réservation pour « ${stay} » (réf. ${ref}). Vous pouvez nous contacter si vous avez des questions.\n\nL’équipe ColoCrew`,
  },
  {
    key: "custom",
    label: "Personnalisé",
    subject: () => "",
    body: () => "",
  },
];

/* ── Utilities ─────────────────────────────────────────────────────────── */

function tsToMs(v) {
  if (v?.toMillis) return v.toMillis();
  if (typeof v === "number") return v;
  const p = Date.parse(String(v || ""));
  return Number.isNaN(p) ? 0 : p;
}

function toAmount(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmt(ms) {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("fr-FR", {
    day: "numeric", month: "short", year: "numeric",
  });
}

function fmtDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

function fmtCur(v) {
  const n = toAmount(v);
  if (n === null) return "—";
  return `${n.toLocaleString("fr-FR")} €`;
}

function reservationChildCount(item) {
  const childrenCount = Array.isArray(item?.children) ? item.children.length : 0;
  if (childrenCount > 0) return childrenCount;
  const declaredCount = Number(item?.numberOfChildren);
  return Number.isFinite(declaredCount) && declaredCount > 0 ? declaredCount : 1;
}

function countReservationChildren(items) {
  return (items || []).reduce((total, item) => total + reservationChildCount(item), 0);
}

function canonicalStayName(value) {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return normalized === "mycreativesurfcamp" ? "my-creative-surf-camp" : value;
}

function normalizePlace(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function isRoadTransportMode(value) {
  const mode = normalizePlace(value);
  return mode.includes("bus") || mode.includes("autocar") || mode.includes("minibus");
}

function timeToMinutes(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function reservationTransportReminderLines(extra) {
  const departureMinutes = timeToMinutes(extra.departureTime);
  const returnMinutes = timeToMinutes(extra.returnTime);
  return [
    departureMinutes !== null && departureMinutes < 12 * 60 ? "🥪 Pensez à prévoir un <strong>pique-nique pour le déjeuner</strong>." : null,
    returnMinutes !== null && returnMinutes >= 19 * 60 ? "🍽️ Un <strong>repas sera prévu sur place</strong>, mais l'arrivée étant tardive, pensez à prévoir un pique-nique ou un encas pour le dîner." : null,
    "💧 Merci de prévoir <strong>de l'eau et un goûter</strong> pour le trajet.",
    "⏱️ Le rendez-vous est fixé <strong>au moins 45 minutes avant le départ du train</strong>.",
    "💊 Si votre enfant a un traitement médical, merci de prévoir les <strong>médicaments dans leur emballage d'origine avec l'ordonnance</strong>.",
    "📝 Si votre enfant se rend seul au point de rendez-vous, rentre seul ou est récupéré par une tierce personne, merci de nous fournir la <strong>décharge de responsabilité ci-jointe</strong>.",
  ].filter(Boolean);
}

function segmentStopCityForReservation(transport, segment) {
  return transport.direction === "retour" ? segment?.to : segment?.from;
}

function passengerTransportCity(transport, passenger, fallbackItem) {
  return passenger?.pickupCity
    || (transport.direction === "retour" ? passenger?.returnCity || fallbackItem?.returnCity : passenger?.departureCity || fallbackItem?.departureCity)
    || "";
}

function findPassengerSegment(transport, passenger, fallbackItem) {
  const city = normalizePlace(passengerTransportCity(transport, passenger, fallbackItem));
  if (!city) return null;
  return [...(transport.segments || []), ...(transport.branches || [])].find((segment) =>
    normalizePlace(segmentStopCityForReservation(transport, segment)) === city
    || (segment.stops || []).some((stop) => normalizePlace(stop.city) === city),
  ) || null;
}

function staffMemberById(transport, staffId) {
  if (!transport || !staffId) return null;
  return (transport.staff || []).find((member) => member.id === staffId || member.memberId === staffId) || null;
}

function convoyageLeadForSegment(transport, segment) {
  if (!transport) return null;
  const assignedIds = [...new Set(segment?.assignedStaffIds || [])].filter(Boolean);
  const lead = staffMemberById(transport, transport.leadStaffId);
  if (lead && (!assignedIds.length || assignedIds.includes(lead.id) || assignedIds.includes(lead.memberId))) return lead;
  if (assignedIds.length === 1) return staffMemberById(transport, assignedIds[0]);
  return assignedIds.map((id) => staffMemberById(transport, id)).find(Boolean) || lead || (transport.staff || [])[0] || null;
}

function ticketSegmentLabelForReservation(ticket, segments = []) {
  const segment = segments.find((item) => item.id === ticket.segmentId);
  return segment ? `${segment.from || "Départ"} > ${segment.to || "Arrivée"}` : ticket.segmentLabel || "";
}

/**
 * Adds a validated reservation to the convoys of its session (one per direction, when a single
 * convoy of the right day stops in the family's city). 2026 convoys only know their `week`: it is
 * rebuilt from the séjour's dates.
 */
async function syncReservationToMatchingTransports(reservationId, data) {
  if (normalizeReservationStatus(data.status) !== "validated") return 0;
  const transportsSnap = await getDocs(collection(db, COLLECTIONS.TRANSPORTS));
  const transports = transportsSnap.docs.map((transportDoc) => ({ id: transportDoc.id, ...transportDoc.data() }));
  let legacyWeek = "";
  if (data.sejour?.id && transports.some((transport) => !transport.sessionIds?.length && !transport.date && transport.week)) {
    const sejourSnap = await getDoc(doc(db, COLLECTIONS.SEJOURS, data.sejour.id)).catch(() => null);
    legacyWeek = sejourSnap?.exists() ? legacyWeekOf(sejourSnap.data().dates, data.sejour.startDate) : "";
  }
  let synced = 0;

  for (const { transport, city } of matchReservationTransports(transports, data, { legacyWeek })) {
    const passengers = Array.isArray(transport.passengers) ? transport.passengers : [];
    if (passengers.some((passenger) => passenger.reservationId === reservationId)) continue;
    await updateDoc(doc(db, COLLECTIONS.TRANSPORTS, transport.id), {
      passengers: [...passengers, { reservationId, pickupCity: city }],
      updatedAt: serverTimestamp(),
    });
    synced += 1;
  }
  return synced;
}

async function removeReservationFromAllTransports(reservationId) {
  const transportsSnap = await getDocs(collection(db, COLLECTIONS.TRANSPORTS));
  let removed = 0;

  for (const transportDoc of transportsSnap.docs) {
    const transport = { id: transportDoc.id, ...transportDoc.data() };
    const passengers = Array.isArray(transport.passengers) ? transport.passengers : [];
    const nextPassengers = passengers.filter((passenger) => passenger.reservationId !== reservationId);
    if (nextPassengers.length === passengers.length) continue;
    await updateDoc(doc(db, COLLECTIONS.TRANSPORTS, transport.id), {
      passengers: nextPassengers,
      updatedAt: serverTimestamp(),
    });
    removed += passengers.length - nextPassengers.length;
  }

  return removed;
}

async function resyncReservationTransports(reservationId, data) {
  await removeReservationFromAllTransports(reservationId);
  return syncReservationToMatchingTransports(reservationId, data);
}

function reservationDataForSync(item, overrides = {}) {
  const base = item.raw || {};
  return {
    ...base,
    status: overrides.status ?? item.status ?? base.status,
    numeroDeReservation: overrides.numeroDeReservation ?? item.numeroDeReservation ?? base.numeroDeReservation,
    legal: {
      ...(base.legal || {}),
      firstName: overrides.legalFirstName ?? base.legal?.firstName,
      lastName: overrides.legalLastName ?? base.legal?.lastName,
      email: overrides.email ?? item.email ?? base.legal?.email,
      phone: overrides.phone ?? item.phone ?? base.legal?.phone,
    },
    minor: base.minor || { children: item.children || [] },
    sejour: {
      ...(base.sejour || {}),
      id: overrides.sejourId ?? base.sejour?.id,
      sessionId: overrides.sessionId ?? base.sejour?.sessionId,
      name: overrides.sejourName ?? item.sejourName ?? base.sejour?.name,
      startDate: overrides.sejourStartDate ?? item.sejourStartDate ?? base.sejour?.startDate,
      endDate: overrides.sejourEndDate ?? item.sejourEndDate ?? base.sejour?.endDate,
      ageGroup: overrides.sejourAgeGroup ?? item.sejourAgeGroup ?? base.sejour?.ageGroup,
    },
    transport: {
      ...(base.transport || {}),
      departureCity: overrides.departureCity ?? item.departureCity ?? base.transport?.departureCity,
      returnCity: overrides.returnCity ?? item.returnCity ?? base.transport?.returnCity,
    },
  };
}

/**
 * Sessions a reservation can be booked on: every session of the open (non-archived) seasons,
 * from the live catalog. Archived seasons are read-only in /dashboard/archives.
 */
function useBookableSessions() {
  const { archivedSeasons } = useSeasons();
  const catalog = useSessionCatalog();
  return useMemo(() => ({
    ...catalog,
    sessions: catalog.sessions.filter((session) => !archivedSeasons.has(session.season)),
  }), [catalog, archivedSeasons]);
}

function sessionOptionLabel(session) {
  return `${session.sejourName} — ${session.week} · ${formatDateRange(session.startDate, session.endDate)}`;
}

/** Fields written on a reservation when it is attached to a catalog session. */
function sessionPatch(session, ageGroup) {
  return {
    season: session.season,
    "sejour.id": session.sejourId,
    "sejour.sessionId": session.id,
    "sejour.name": session.sejourName,
    "sejour.startDate": session.startDate,
    "sejour.endDate": session.endDate,
    "sejour.ageGroup": ageGroup || "",
  };
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function wrapPdfText(text, font, size, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) current = candidate;
    else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

async function buildConvocationPdf(item, extra) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageSize = [595.28, 841.89];
  const margin = 48;
  const lineHeight = 15;
  let page;
  let y;

  const newPage = () => {
    page = pdf.addPage(pageSize);
    y = pageSize[1] - margin;
    page.drawText("ColoCrew", { x: margin, y, size: 22, font: bold, color: rgb(0.72, 0.2, 0.42) });
    page.drawText(`Réservation ${item.numeroDeReservation || item.id?.slice(0, 8) || ""}`, {
      x: 365, y: y + 3, size: 9, font: regular, color: rgb(0.4, 0.4, 0.4),
    });
    y -= 44;
  };

  const ensureSpace = (height = 30) => {
    if (y - height < margin) newPage();
  };

  const drawLine = (text, options = {}) => {
    const size = options.size || 10.5;
    const font = options.bold ? bold : regular;
    const indent = options.indent || 0;
    const lines = wrapPdfText(text, font, size, pageSize[0] - (margin * 2) - indent);
    ensureSpace(lines.length * lineHeight + 4);
    for (const line of lines) {
      page.drawText(line, {
        x: margin + indent, y, size, font,
        color: options.color || rgb(0.12, 0.08, 0.2),
      });
      y -= lineHeight;
    }
    y -= options.after ?? 3;
  };

  const section = (title) => {
    ensureSpace(32);
    y -= 4;
    page.drawText(title.toUpperCase(), { x: margin, y, size: 9, font: bold, color: rgb(0.72, 0.2, 0.42) });
    y -= 19;
  };

  newPage();
  drawLine("CONVOCATION FAMILLE", { size: 18, bold: true, after: 14 });
  drawLine(`Bonjour ${item.nom !== "—" ? item.nom : ""},`);
  drawLine(`Voici les informations de convoyage pour le séjour ${item.sejourName}. Merci de vous présenter à l'heure indiquée.`, { after: 10 });

  section("Participant");
  const children = item.children?.length ? item.children : [{ firstName: item.childName, lastName: "" }];
  children.forEach((child) => drawLine(`${child.firstName || ""} ${child.lastName || ""}`.trim(), { bold: true }));

  section("Aller");
  drawLine(`Date : ${fmtDate(item.sejourStartDate) || "À compléter"}`);
  drawLine(`Ville : ${extra.departureCity || item.departureCity || "À compléter"}`);
  drawLine(`Rendez-vous : ${extra.meetingPoint || "À compléter"}`);
  drawLine(`Heure de rendez-vous : ${extra.meetingTime || extra.departureTime || "À compléter"}`);
  drawLine(`Départ : ${extra.departureTime || "À compléter"}${extra.trainNumber ? ` - ${extra.trainType || "Train"} ${extra.trainNumber}` : ""}`);

  section("Retour");
  drawLine(`Date : ${fmtDate(item.sejourEndDate) || "À compléter"}`);
  drawLine(`Ville : ${extra.returnCity || item.returnCity || item.departureCity || "À compléter"}`);
  drawLine(`Rendez-vous : ${extra.returnMeetingPoint || "À compléter"}`);
  drawLine(`Arrivée prévue : ${extra.returnTime || "À compléter"}`);

  if (extra.convoyeur || extra.convoyeurPhone) {
    section("Contact convoyage");
    drawLine(`${extra.convoyeur || "Équipe ColoCrew"}${extra.convoyeurPhone ? ` - ${extra.convoyeurPhone}` : ""}`);
  }
  if (extra.toBring) {
    section("À apporter");
    extra.toBring.split("\n").filter(Boolean).forEach((line) => drawLine(`- ${line}`));
  }
  if (extra.notes) {
    section("Informations complémentaires");
    extra.notes.split("\n").filter(Boolean).forEach((line) => drawLine(line));
  }

  ensureSpace(45);
  y -= 12;
  drawLine("ColoCrew - contact@colocrew.com - 01 84 21 02 30", { size: 9, color: rgb(0.45, 0.45, 0.45) });
  return pdf.save();
}

function generateRef() {
  const n = new Date();
  const dd = String(n.getDate()).padStart(2, "0");
  const mm = String(n.getMonth() + 1).padStart(2, "0");
  const rnd = Math.floor(Math.random() * 900) + 100;
  return `RES-${dd}${mm}${rnd}`;
}

export function mapReservation(snap) {
  const d = snap.data() || {};
  const legal     = d.legal     || {};
  const minor     = d.minor     || {};
  const sejour    = d.sejour    || {};
  const transport = d.transport || {};
  const pricing   = d.pricing   || d.payment || {};
  const options   = d.options   || {};

  const children   = minor.children || [];
  const firstChild = children[0] || d.child || d.participant || {};

  return {
    id: snap.id,
    status: normalizeReservationStatus(d.status),
    season: seasonOfRecord(d),
    sessionId: reservationSessionId(d),
    sejourId: sejour.id || "",
    archived: d.archived === true,
    depositPaid: (d.payment?.depositStatus || "") === "paid",
    numeroDeReservation: d.numeroDeReservation || "",
    tokenUnique: d.tokenUnique || "",
    nom: `${legal.firstName || legal.prenom || ""} ${legal.lastName || legal.nom || ""}`.trim() || d.name || "—",
    email: legal.email || d.email || "—",
    phone: legal.phone || legal.telephone || d.phone || "—",
    relation: legal.relation || "",
    relationOther: legal.relationOther || "",
    address: legal.address || "",
    city: legal.city || "",
    postalCode: legal.postalCode || "",
    cafOrSecu: legal.cafOrSecu || "",
    qf: legal.qf ?? "",
    promoCode: legal.promoCode || "",
    message: legal.message || "",
    justificatifUrl: legal.justificatifUrl || "",
    numberOfChildren: minor.numberOfChildren || "1",
    children,
    childName: `${firstChild.firstName || ""} ${firstChild.lastName || ""}`.trim() || firstChild.name || "—",
    sejourName:      canonicalStayName(sejour.name || d.sejourName) || "—",
    sejourStartDate: sejour.startDate || "",
    sejourEndDate:   sejour.endDate   || "",
    sejourAgeGroup:  sejour.ageGroup  || "",
    // S1, S2… comes from the session catalog (see `withSession`), never from hard-coded dates.
    week:            sejour.week || "",
    departureCity: transport.departureCity || transport.stationName || transport.station || "",
    returnCity:    transport.returnCity || "",
    transportFee:  toAmount(transport.fee ?? d.transportFee ?? null),
    paymentMethod: options.paymentMethod || pricing.paymentMethod || "",
    paymentStatus: pricing.paymentStatus || d.paymentStatus || "not_paid",
    totalPrice:    toAmount(pricing.totalPrice ?? pricing.total ?? null),
    estimatedMin:  toAmount(pricing.estimatedPriceMin ?? pricing.basePriceMin ?? null),
    estimatedMax:  toAmount(pricing.estimatedPriceMax ?? pricing.basePriceMax ?? null),
    basePricePerChildMin: toAmount(pricing.basePriceMin ?? null),
    basePricePerChildMax: toAmount(pricing.basePriceMax ?? null),
    insuranceFee:  toAmount(pricing.insuranceFee ?? null),
    alreadyPaid:   toAmount(pricing.alreadyPaid ?? null),
    remainingValue: toAmount(pricing.remainingValue ?? null),
    cafEligible: !!pricing.cafEligible,
    cafAmount:   toAmount(pricing.cafAmount ?? null),
    resteACharge: toAmount(pricing.resteACharge ?? null),
    requestedPrice: toAmount(
      pricing.requested ?? pricing.estimatedPriceMax ??
      pricing.basePriceMax ?? sejour.priceMax ?? sejour.basePrice ?? d.basePrice ?? null,
    ),
    finalPrice: toAmount(d.finalPrice ?? pricing.validatedPrice ?? (pricing.priceStatus === "validated" ? pricing.totalPrice : null)),
    notes:     d.notes || "",
    dateMs:    tsToMs(d.createdAt),
    dateUpdatedMs: tsToMs(d.updatedAt),
    raw: d,
  };
}

/* ── Document generators ────────────────────────────────────────────────── */

function buildConvocationHTML(item, extra) {
  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const childRows = item.children?.length > 0
    ? item.children.map((c, i) => `
        <tr>
          <td>${item.children.length > 1 ? `Enfant ${i + 1}` : "Nom du jeune"}</td>
          <td><strong>${c.firstName || ""} ${c.lastName || ""}</strong>
          ${c.birthDate ? `<br><small>Né(e) le ${fmtDate(c.birthDate) || c.birthDate}</small>` : ""}
          ${c.birthPlace ? `<br><small>à ${c.birthPlace}</small>` : ""}
          </td>
        </tr>`).join("")
    : `<tr><td>Nom du jeune</td><td><strong>${item.childName}</strong></td></tr>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Convocation — ${item.sejourName}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',Arial,sans-serif;max-width:760px;margin:0 auto;padding:40px 32px;color:#1e1535;font-size:14px;line-height:1.5}
  .logo{font-size:28px;font-weight:900;color:#B8336A;letter-spacing:-0.02em}
  .header{display:flex;align-items:flex-start;justify-content:space-between;border-bottom:3px solid #B8336A;padding-bottom:18px;margin-bottom:28px}
  .header-right{text-align:right;font-size:12px;color:#666;line-height:1.7}
  .doc-title{font-size:22px;font-weight:900;text-transform:uppercase;letter-spacing:0.15em;color:#B8336A;text-align:center;border:2px solid #B8336A;padding:14px 20px;margin:0 0 26px;border-radius:6px}
  .intro{background:#fdf0f5;border-left:4px solid #B8336A;padding:14px 18px;border-radius:0 8px 8px 0;margin-bottom:24px;font-size:14px}
  .section-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#B8336A;border-bottom:2px solid #f5e8f0;padding-bottom:6px;margin:24px 0 12px}
  table{width:100%;border-collapse:collapse;margin-bottom:4px;font-size:13.5px}
  tr:nth-child(even){background:#fdf8fc}
  td{padding:9px 13px;border-bottom:1px solid #f0e8f5;vertical-align:top}
  td:first-child{font-weight:700;color:#7c3a6a;width:38%}
  .highlight-box{background:#fff5fb;border:1px solid #f0b8ce;border-radius:8px;padding:14px 18px;margin:12px 0;font-size:14px}
  .items{background:#faf8fe;border-radius:8px;padding:12px 18px;font-size:13.5px;white-space:pre-line;line-height:1.8}
  .sig-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:36px}
  .sig-box{border:1px solid #ddd;border-radius:8px;padding:14px;min-height:90px}
  .sig-box h4{font-size:11px;text-transform:uppercase;color:#999;letter-spacing:0.08em;margin-bottom:8px}
  .footer{margin-top:36px;text-align:center;font-size:11px;color:#aaa;border-top:1px solid #f0e8f5;padding-top:14px}
  .print-btn{text-align:center;margin:32px 0 0}
  .print-btn button{padding:11px 30px;background:#B8336A;color:#fff;border:none;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer}
  @media print{.print-btn{display:none}body{padding:20px}}
</style>
</head>
<body>
  <div class="header">
    <div><div class="logo">ColoCrew</div><div style="font-size:12px;color:#999;margin-top:3px">Association de séjours éducatifs</div></div>
    <div class="header-right">
      <div>Réf. <strong>${item.numeroDeReservation || item.id?.slice(0, 8) || "—"}</strong></div>
      <div>Paris, le ${today}</div>
    </div>
  </div>

  <div class="doc-title">Convocation</div>

  <div class="intro">
    Nous avons le plaisir de convoquer votre enfant pour le séjour <strong>${item.sejourName}</strong>.
    Merci de lire attentivement les informations ci-dessous et d'être présent(e) à l'heure indiquée.
  </div>

  <div class="section-title">Participant</div>
  <table><tbody>${childRows}</tbody></table>

  <div class="section-title">Responsable légal</div>
  <table><tbody>
    <tr><td>Nom</td><td>${item.nom}</td></tr>
    <tr><td>Email</td><td>${item.email}</td></tr>
    <tr><td>Téléphone</td><td>${item.phone}</td></tr>
  </tbody></table>

  <div class="section-title">Informations sur le séjour</div>
  <table><tbody>
    <tr><td>Séjour</td><td><strong>${item.sejourName}</strong></td></tr>
    ${item.sejourAgeGroup ? `<tr><td>Tranche d'âge</td><td>${item.sejourAgeGroup}</td></tr>` : ""}
    ${item.sejourStartDate ? `<tr><td>Début</td><td>${fmtDate(item.sejourStartDate) || item.sejourStartDate}</td></tr>` : ""}
    ${item.sejourEndDate ? `<tr><td>Fin</td><td>${fmtDate(item.sejourEndDate) || item.sejourEndDate}</td></tr>` : ""}
  </tbody></table>

  <div class="section-title">Point de rendez-vous &amp; transport</div>
  <div class="highlight-box">
    <div><strong>Ville de départ :</strong> ${extra.departureCity || item.departureCity || "À préciser"}</div>
    <div>📍 <strong>Lieu de départ :</strong> ${extra.meetingPoint || item.departureCity || "À préciser"}</div>
    ${extra.meetingTime ? `<div style="margin-top:8px">🕐 <strong>Heure de rendez-vous :</strong> ${extra.meetingTime}</div>` : ""}
    ${extra.departureTime ? `<div style="margin-top:8px">🚆 <strong>Départ :</strong> ${extra.departureTime}${extra.trainNumber ? ` — ${extra.trainType || "Train"} ${extra.trainNumber}` : ""}</div>` : ""}
    ${extra.returnTime ? `<div style="margin-top:8px">🔄 <strong>Heure de retour :</strong> ${extra.returnTime}</div>` : ""}
    ${(extra.returnCity || item.returnCity) ? `<div style="margin-top:8px">🏠 <strong>Ville de retour :</strong> ${extra.returnCity || item.returnCity}</div>` : ""}
  </div>

  ${extra.toBring ? `<div class="section-title">À apporter</div><div class="items">${extra.toBring}</div>` : ""}
  ${extra.notes ? `<div class="section-title">Informations complémentaires</div><div class="items">${extra.notes}</div>` : ""}

  <div class="sig-grid">
    <div class="sig-box"><h4>Signature du responsable légal</h4></div>
    <div class="sig-box"><h4>Cachet &amp; signature ColoCrew</h4></div>
  </div>

  <div class="footer">ColoCrew · contact@colocrew.com · Réf. ${item.numeroDeReservation || item.id?.slice(0, 8) || "—"}</div>
  <div class="print-btn"><button onclick="window.print()">🖨 Imprimer / Télécharger PDF</button></div>
</body></html>`;
}

function buildConvoyageHTML(item, extra) {
  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const childRows = item.children?.length > 0
    ? item.children.map((c, i) => `
        <div class="child-card">
          ${item.children.length > 1 ? `<div class="child-num">Enfant ${i + 1}</div>` : ""}
          <table><tbody>
            <tr><td>Nom</td><td><strong>${c.firstName || ""} ${c.lastName || ""}</strong></td></tr>
            ${c.birthDate ? `<tr><td>Date de naissance</td><td>${fmtDate(c.birthDate) || c.birthDate}</td></tr>` : ""}
            ${c.birthPlace ? `<tr><td>Lieu de naissance</td><td>${c.birthPlace}</td></tr>` : ""}
            ${c.address ? `<tr><td>Adresse</td><td>${c.address}${c.postalCode ? ", " + c.postalCode : ""}${c.city ? " " + c.city : ""}</td></tr>` : ""}
          </tbody></table>
        </div>`).join("")
    : `<div class="child-card"><table><tbody>
        <tr><td>Nom</td><td><strong>${item.childName}</strong></td></tr>
      </tbody></table></div>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Bon de Convoyage — ${item.sejourName}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',Arial,sans-serif;max-width:760px;margin:0 auto;padding:40px 32px;color:#1e1535;font-size:14px;line-height:1.5}
  .logo{font-size:28px;font-weight:900;color:#B8336A;letter-spacing:-0.02em}
  .header{display:flex;align-items:flex-start;justify-content:space-between;border-bottom:3px solid #B8336A;padding-bottom:18px;margin-bottom:28px}
  .header-right{text-align:right;font-size:12px;color:#666;line-height:1.7}
  .doc-title{font-size:22px;font-weight:900;text-transform:uppercase;letter-spacing:0.15em;color:#B8336A;text-align:center;border:2px solid #B8336A;padding:14px 20px;margin:0 0 26px;border-radius:6px}
  .section-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#B8336A;border-bottom:2px solid #f5e8f0;padding-bottom:6px;margin:24px 0 12px}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  tr:nth-child(even){background:#fdf8fc}
  td{padding:9px 13px;border-bottom:1px solid #f0e8f5;vertical-align:top}
  td:first-child{font-weight:700;color:#7c3a6a;width:38%}
  .child-card{background:#faf8fe;border:1px solid rgba(120,90,160,0.1);border-radius:10px;padding:14px;margin-bottom:10px}
  .child-num{font-size:10px;font-weight:800;text-transform:uppercase;color:#B8336A;letter-spacing:0.08em;margin-bottom:8px}
  .journey-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:8px}
  .journey-card{border-radius:10px;padding:16px 18px}
  .journey-card.aller{background:#f0fdf4;border:1px solid #a7f3d0}
  .journey-card.retour{background:#fff7f0;border:1px solid #fed7aa}
  .journey-card h3{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:10px}
  .journey-card.aller h3{color:#059669}
  .journey-card.retour h3{color:#ea580c}
  .journey-row{display:flex;gap:10px;margin-bottom:6px;font-size:13px}
  .journey-label{font-weight:700;min-width:90px;color:#555}
  .urgency-box{background:#fff8dc;border:1px solid #fcd34d;border-radius:8px;padding:14px 18px;margin:8px 0;font-size:13.5px}
  .items{background:#faf8fe;border-radius:8px;padding:12px 18px;font-size:13.5px;white-space:pre-line;line-height:1.8}
  .sig-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:36px}
  .sig-box{border:1px solid #ddd;border-radius:8px;padding:14px;min-height:90px}
  .sig-box h4{font-size:11px;text-transform:uppercase;color:#999;letter-spacing:0.08em;margin-bottom:8px}
  .footer{margin-top:36px;text-align:center;font-size:11px;color:#aaa;border-top:1px solid #f0e8f5;padding-top:14px}
  .print-btn{text-align:center;margin:32px 0 0}
  .print-btn button{padding:11px 30px;background:#B8336A;color:#fff;border:none;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer}
  @media print{.print-btn{display:none}body{padding:20px}}
</style>
</head>
<body>
  <div class="header">
    <div><div class="logo">ColoCrew</div><div style="font-size:12px;color:#999;margin-top:3px">Association de séjours éducatifs</div></div>
    <div class="header-right">
      <div>Réf. <strong>${item.numeroDeReservation || item.id?.slice(0, 8) || "—"}</strong></div>
      <div>Paris, le ${today}</div>
    </div>
  </div>

  <div class="doc-title">Bon de Convoyage</div>

  <div class="section-title">Participant${item.children?.length > 1 ? "s" : ""}</div>
  ${childRows}

  <div class="section-title">Responsable légal</div>
  <table><tbody>
    <tr><td>Nom</td><td>${item.nom}</td></tr>
    <tr><td>Téléphone</td><td><strong>${item.phone}</strong></td></tr>
    <tr><td>Email</td><td>${item.email}</td></tr>
    ${item.address ? `<tr><td>Adresse</td><td>${item.address}${item.postalCode ? ", " + item.postalCode : ""}${item.city ? " " + item.city : ""}</td></tr>` : ""}
  </tbody></table>

  <div class="section-title">Itinéraire</div>
  <div class="journey-grid">
    <div class="journey-card aller">
      <h3>↑ Aller</h3>
      <div class="journey-row"><span class="journey-label">Ville</span><span>${item.departureCity || "—"}</span></div>
      <div class="journey-row"><span class="journey-label">Point RDV</span><span>${extra.meetingPoint || "—"}</span></div>
      <div class="journey-row"><span class="journey-label">Heure</span><span><strong>${extra.departureTime || "—"}</strong></span></div>
      ${item.sejourStartDate ? `<div class="journey-row"><span class="journey-label">Date</span><span>${fmtDate(item.sejourStartDate) || item.sejourStartDate}</span></div>` : ""}
    </div>
    <div class="journey-card retour">
      <h3>↓ Retour</h3>
      <div class="journey-row"><span class="journey-label">Ville</span><span>${item.returnCity || item.departureCity || "—"}</span></div>
      <div class="journey-row"><span class="journey-label">Point RDV</span><span>${extra.returnMeetingPoint || extra.meetingPoint || "—"}</span></div>
      <div class="journey-row"><span class="journey-label">Heure</span><span><strong>${extra.returnTime || "—"}</strong></span></div>
      ${item.sejourEndDate ? `<div class="journey-row"><span class="journey-label">Date</span><span>${fmtDate(item.sejourEndDate) || item.sejourEndDate}</span></div>` : ""}
    </div>
  </div>

  ${extra.convoyeur ? `
  <div class="section-title">Convoyeur responsable</div>
  <table><tbody>
    <tr><td>Nom</td><td><strong>${extra.convoyeur}</strong></td></tr>
    ${extra.convoyeurPhone ? `<tr><td>Téléphone</td><td>${extra.convoyeurPhone}</td></tr>` : ""}
  </tbody></table>` : ""}

  ${extra.urgency ? `
  <div class="section-title">Contact d'urgence</div>
  <div class="urgency-box">⚠️ ${extra.urgency}</div>` : ""}

  ${extra.notes ? `<div class="section-title">Informations complémentaires</div><div class="items">${extra.notes}</div>` : ""}

  <div class="sig-grid">
    <div class="sig-box"><h4>Signature du responsable légal<br>(remise de l'enfant)</h4></div>
    <div class="sig-box"><h4>Signature convoyeur<br>(prise en charge)</h4></div>
    <div class="sig-box"><h4>Signature convoyeur<br>(remise retour)</h4></div>
  </div>

  <div class="footer">ColoCrew · contact@colocrew.com · Réf. ${item.numeroDeReservation || item.id?.slice(0, 8) || "—"}</div>
  <div class="print-btn"><button onclick="window.print()">🖨 Imprimer / Télécharger PDF</button></div>
</body></html>`;
}

/* ── Shared sub-components ─────────────────────────────────────────────── */

function InfoRow({ label, value, accent, mono }) {
  if (value === null || value === undefined || value === "" || value === "—") return null;
  return (
    <div className="rp-info-row">
      <span className="rp-info-label">{label}</span>
      <span className={`rp-info-value${accent ? " rp-info-accent" : ""}${mono ? " rp-info-mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}

function PanelSection({ icon, title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rp-section">
      <button type="button" className="rp-section-header" onClick={() => setOpen(o => !o)}>
        <span className="rp-section-icon">{icon}</span>
        <span className="rp-section-title">{title}</span>
        <svg className={`rp-section-chevron${open ? " is-open" : ""}`} width="13" height="13"
          viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && <div className="rp-section-body">{children}</div>}
    </div>
  );
}

/* ── Panel tabs ─────────────────────────────────────────────────────────── */

function PanelInfoTab({ item }) {
  const money = reservationMoney(item.raw);
  const paymentMethodLabel =
    item.paymentMethod === "CB" ? "Carte bancaire" :
    item.paymentMethod === "chequeVirement" ? "Chèque / Virement" :
    item.paymentMethod || null;

  const paymentStatusLabel =
    item.paymentStatus === "paid"        ? "✅ Payé" :
    item.paymentStatus === "in_progress" ? "🕐 En cours" : "⏳ Non payé";

  const relation = item.relation
    ? `${item.relation}${item.relationOther ? ` (${item.relationOther})` : ""}` : null;

  return (
    <div className="rp-info-tab">
      <PanelSection icon="🏕️" title="Séjour">
        <InfoRow label="Nom" value={item.sejourName} />
        <InfoRow label="Saison" value={item.season} />
        <InfoRow label="Session" value={item.sessionLabel || (item.sessionId ? "Hors catalogue" : "Non rattachée")} />
        <InfoRow label="Statut" value={RESERVATION_STATUS_META[item.status]?.label} />
        <InfoRow label="Tranche d'âge" value={item.sejourAgeGroup} />
        <InfoRow label="Début" value={fmtDate(item.sejourStartDate)} />
        <InfoRow label="Fin" value={fmtDate(item.sejourEndDate)} />
      </PanelSection>

      <PanelSection icon="👧" title={`Enfant${item.children?.length > 1 ? "s" : ""} (${item.children?.length || 1})`}>
        {item.children?.length > 0 ? item.children.map((c, i) => (
          <div key={i} className="rp-child-block">
            {item.children.length > 1 && <div className="rp-child-index">Enfant {i + 1}</div>}
            <InfoRow label="Nom" value={`${c.firstName || ""} ${c.lastName || ""}`.trim()} />
            <InfoRow label="Naissance" value={fmtDate(c.birthDate) || c.birthDate} />
            <InfoRow label="Lieu de naissance" value={c.birthPlace} />
            {c.address && <InfoRow label="Adresse" value={`${c.address}${c.postalCode ? ", " + c.postalCode : ""}${c.city ? " " + c.city : ""}`} />}
          </div>
        )) : <InfoRow label="Nom" value={item.childName} />}
      </PanelSection>

      <PanelSection icon="👤" title="Responsable légal">
        <InfoRow label="Nom" value={item.nom} />
        <InfoRow label="Lien de parenté" value={relation} />
        <InfoRow label="Email" value={item.email} />
        <InfoRow label="Téléphone" value={item.phone} />
        {item.address && (
          <InfoRow label="Adresse" value={`${item.address}${item.postalCode ? ", " + item.postalCode : ""}${item.city ? " " + item.city : ""}`} />
        )}
        <InfoRow label="N° CAF / Sécu" value={item.cafOrSecu} mono />
        <InfoRow label="Quotient familial" value={cafFieldsNeeded({ qf: item.qf }).qf ? null : `${item.qf} €`} />
        {item.promoCode && <InfoRow label="Code promo" value={item.promoCode} accent />}
        {item.justificatifUrl && (
          <div className="rp-info-row">
            <span className="rp-info-label">Justificatif</span>
            <a href={item.justificatifUrl} target="_blank" rel="noopener noreferrer" className="rp-link">Télécharger →</a>
          </div>
        )}
        {item.message && (
          <div className="rp-message-block">
            <span className="rp-info-label">Message</span>
            <p className="rp-message-text">{item.message}</p>
          </div>
        )}
      </PanelSection>

      <PanelSection icon="🚌" title="Transport">
        <InfoRow label="Départ" value={item.departureCity || "Sur place"} />
        <InfoRow label="Retour" value={item.returnCity || (item.departureCity ? "—" : "Sur place")} />
        <InfoRow label="Frais transport" value={item.transportFee !== null ? fmtCur(item.transportFee) : "Inclus / Sur place"} />
      </PanelSection>

      <PanelSection icon="🏷️" title={money.priced ? "Prix" : "Prix (estimation, devis pas encore fait)"}>
        {!money.priced && item.estimatedMin !== null && item.estimatedMax !== null && item.estimatedMin !== item.estimatedMax && (
          <InfoRow label="Fourchette" value={`${fmtCur(item.estimatedMin)} – ${fmtCur(item.estimatedMax)}`} />
        )}
        <InfoRow label="Prix du séjour" value={fmtCur(money.stay)} />
        {money.discount && <InfoRow label="dont remise" value={`${discountLabel(money.discount)} (− ${fmtCur(money.discount.amount)})`} />}
        <InfoRow label="Prix du transport" value={fmtCur(money.transport)} />
        <InfoRow label="Prix total" value={fmtCur(money.total)} accent />
        {item.insuranceFee > 0 && <InfoRow label="Assurance" value={fmtCur(item.insuranceFee)} />}
      </PanelSection>

      <PanelSection icon="💳" title={money.funders.length > 1 ? "Financement" : "Paiement"}>
        {money.funders.length === 1 ? (
          <>
            <InfoRow label="Payé" value={fmtCur(money.paid)} />
            <InfoRow label="Reste à payer" value={fmtCur(money.remaining)} accent={money.remaining > 0} />
          </>
        ) : (
        <div className="rp-funding-table" role="table" aria-label="Répartition du financement">
          <div className="rp-funding-row is-head" role="row">
            <span role="columnheader">Qui paie</span><span role="columnheader">Part</span>
            <span role="columnheader">Payé</span><span role="columnheader">Reste</span>
          </div>
          {money.funders.map((funder) => (
            <div key={funder.id} className="rp-funding-row" role="row">
              <span role="cell">{funder.label}</span><span role="cell">{fmtCur(funder.amount)}</span>
              <span role="cell">{fmtCur(funder.paid)}</span>
              <span role="cell" className={funder.remaining > 0 ? "is-due" : "is-done"}>{fmtCur(funder.remaining)}</span>
            </div>
          ))}
          {money.funders.length > 1 && (
            <div className="rp-funding-row is-total" role="row">
              <span role="cell">Total</span><span role="cell">{fmtCur(money.total)}</span>
              <span role="cell">{fmtCur(money.paid)}</span><span role="cell">{fmtCur(money.remaining)}</span>
            </div>
          )}
        </div>
        )}
        <InfoRow label="Mode de paiement" value={paymentMethodLabel} />
        <InfoRow label="Statut famille" value={paymentStatusLabel} />
        <InfoRow label="Acompte" value={item.depositPaid ? "Reçu" : null} />
      </PanelSection>

      <details className="rp-raw-details">
        <summary>Données brutes (JSON)</summary>
        <pre className="rp-raw-pre">{JSON.stringify(item.raw || {}, null, 2)}</pre>
      </details>
    </div>
  );
}

const COLOCREW_RIB = {
  titulaire: "COLOCREW",
  iban: "FR76 1695 8000 0158 6780 6033 040",
  bic: "QNTOFRP1XXX",
};

function suiteEmailRow(label, value, opts = {}) {
  return `
    <tr>
      <td style="padding:7px 14px;font-size:13px;color:#5a4f6b;border-bottom:1px solid #f0e3ee;">${label}</td>
      <td style="padding:7px 14px;font-size:13px;text-align:right;font-weight:700;color:${opts.accent ? "#B8336A" : "#1e1535"};border-bottom:1px solid #f0e3ee;white-space:nowrap;">${value}</td>
    </tr>`;
}

function suiteEmailButton(href, label) {
  return `
    <div style="text-align:center;margin:14px 0;">
      <a href="${href}" style="display:inline-block;background:#B8336A;color:#fff;padding:13px 30px;text-decoration:none;border-radius:100px;font-weight:700;font-size:14px;box-shadow:0 4px 14px rgba(184,51,106,0.3);">${label}</a>
    </div>`;
}

function buildSuiteEmailHtml({
  nom, sejour, ref, introText,
  sejourPriceNum, transportAmountNum, totalNum, funders = [], resteACharge,
  alreadyPaid = 0, amountDueNow, discount,
  link, installmentsEnabled, installmentsCount, depositLink,
  priceDefined = true,
  paymentFailed = false,
}) {
  const parts = [];
  parts.push(`<p style="font-size:14px;color:#1e1535;line-height:1.6;margin:0 0 10px;">Bonjour ${escapeEmailHtml(nom)},</p>`);
  if (introText.trim()) {
    parts.push(`<p style="font-size:14px;color:#1e1535;line-height:1.6;margin:0 0 10px;">${escapeEmailHtml(introText).replace(/\n/g, "<br>")}</p>`);
  }

  parts.push(CAF_EMAIL_SLOT);

  if (paymentFailed) {
    parts.push(`
      <div style="border:1px solid #fed7aa;border-radius:10px;padding:12px 14px;margin:0 0 14px;background:#fff7ed;">
        <p style="margin:0 0 5px;font-size:12px;font-weight:800;color:#c2410c;text-transform:uppercase;letter-spacing:0.04em;">Paiement par carte non abouti</p>
        <p style="margin:0;font-size:13px;color:#1e1535;line-height:1.6;">Le dernier pr&eacute;l&egrave;vement sur la carte bancaire n'a pas pu &ecirc;tre valid&eacute;. Le montant d&eacute;j&agrave; r&eacute;gl&eacute; est bien d&eacute;duit du solde ci-dessous.</p>
      </div>`);
  }

  if (priceDefined) {
    const rows = [
      suiteEmailRow(discount ? "Prix du séjour avant remise" : "Prix du séjour", fmtCur(sejourPriceNum)),
      discount ? suiteEmailRow(escapeEmailHtml(discountLabel(discount)), "− " + fmtCur(discount.amount)) : "",
      suiteEmailRow("Transport", fmtCur(transportAmountNum)),
      suiteEmailRow("Prix total", fmtCur(totalNum)),
      ...funders.map((funder) => suiteEmailRow("Pris en charge : " + escapeEmailHtml(funderLabel(funder)), `− ${fmtCur(funder.amount)}`)),
      suiteEmailRow(funders.length ? "Reste à charge de la famille" : "Reste à charge", fmtCur(resteACharge)),
      alreadyPaid > 0 ? suiteEmailRow("Déjà réglé", `− ${fmtCur(alreadyPaid)}`) : "",
      suiteEmailRow("À régler maintenant", fmtCur(amountDueNow), { accent: true }),
    ].join("");
    parts.push(`
      <div style="border:1px solid #f0e3ee;border-radius:10px;overflow:hidden;margin:6px 0 14px;">
        <div style="background:#B8336A;color:#fff;font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:9px 14px;">Devis — ${escapeEmailHtml(sejour)} (réf. ${escapeEmailHtml(ref)})</div>
        <table style="width:100%;border-collapse:collapse;">${rows}</table>
      </div>`);
  } else {
    parts.push(`<p style="font-size:14px;color:#1e1535;line-height:1.6;margin:0 0 10px;">Nous revenons vers vous au sujet de votre réservation pour le séjour "${escapeEmailHtml(sejour)}" (réf. ${escapeEmailHtml(ref)}).</p>`);
  }

  if (link) {
    const label = installmentsEnabled && installmentsCount > 1
      ? (paymentFailed ? `Régler le solde en ${installmentsCount} fois →` : `Payer en ${installmentsCount} fois →`)
      : (paymentFailed ? "Régler le solde en ligne →" : "Payer en ligne par carte →");
    parts.push(suiteEmailButton(link, label));
    parts.push(`<p style="font-size:11.5px;color:#aaa;text-align:center;margin:-6px 0 14px;">Lien valable 48h</p>`);
  }

  if (priceDefined) {
    parts.push(`
      <div style="border:1px dashed #d8b9c8;border-radius:10px;padding:13px 16px;margin:0 0 14px;background:#fdf8fc;">
        <p style="margin:0 0 8px;font-size:11px;font-weight:700;color:#7c3a6a;text-transform:uppercase;letter-spacing:0.04em;">— ou par virement bancaire —</p>
        <table style="width:100%;font-size:12.5px;color:#1e1535;border-collapse:collapse;">
          <tr><td style="padding:2px 0;color:#998aa8;width:80px;">Titulaire</td><td style="font-weight:600;">${COLOCREW_RIB.titulaire}</td></tr>
          <tr><td style="padding:2px 0;color:#998aa8;">IBAN</td><td style="font-weight:600;">${COLOCREW_RIB.iban}</td></tr>
          <tr><td style="padding:2px 0;color:#998aa8;">BIC</td><td style="font-weight:600;">${COLOCREW_RIB.bic}</td></tr>
          <tr><td style="padding:2px 0;color:#998aa8;">Référence</td><td style="font-weight:600;">${escapeEmailHtml(ref)}</td></tr>
        </table>
      </div>`);
  }

  if (depositLink) {
    parts.push(`<p style="font-size:13px;color:#5a4f6b;margin:0 0 4px;">En second choix, vous pouvez simplement verser un acompte de 100 € pour bloquer la place :</p>`);
    parts.push(suiteEmailButton(depositLink, "Verser un acompte de 100€ →"));
  }

  parts.push(`<p style="font-size:12.5px;color:#999;margin:14px 0 0;">N'hésitez pas à nous contacter pour toute question.</p>`);
  return parts.join("");
}

function buildSuiteWhatsAppText({
  nom, sejour, ref, introText,
  sejourPriceNum, transportAmountNum, totalNum, funders = [], resteACharge,
  alreadyPaid, amountDueNow, discount, link, installmentsEnabled, installmentsCount, depositLink, priceDefined,
}) {
  const details = priceDefined ? [
    `Devis pour « ${sejour} » · Réf. ${ref}`,
    `${discount ? "Séjour avant remise" : "Prix du séjour"} : ${fmtCur(sejourPriceNum)}`,
    discount && `${discountLabel(discount)} : − ${fmtCur(discount.amount)}`,
    `Transport : ${fmtCur(transportAmountNum)}`,
    `Prix total : ${fmtCur(totalNum)}`,
    ...funders.map((funder) => `Pris en charge (${funderLabel(funder)}) : − ${fmtCur(funder.amount)}`),
    `${funders.length ? "Reste à charge de la famille" : "Reste à charge"} : ${fmtCur(resteACharge)}`,
    alreadyPaid > 0 && `Déjà réglé : ${fmtCur(alreadyPaid)}`,
    `À régler maintenant : ${fmtCur(amountDueNow)}`,
  ].filter(Boolean).join("\n") : `Votre réservation pour « ${sejour} » (réf. ${ref}).`;

  return [
    `Bonjour ${nom},`,
    introText.trim(),
    details,
    link && `Payer ${installmentsEnabled ? "en " + installmentsCount + " fois" : "en ligne"} (lien valable 48 h) :\n${link}`,
    priceDefined && `Paiement par virement\nTitulaire : ${COLOCREW_RIB.titulaire}\nIBAN : ${COLOCREW_RIB.iban}\nBIC : ${COLOCREW_RIB.bic}\nRéférence : ${ref}`,
    depositLink && `Verser un acompte de 100 € :\n${depositLink}`,
    "L’équipe ColoCrew",
  ].filter(Boolean).join("\n\n");
}

async function saveReservationChange(item, fields, user, activity = []) {
  const ref = doc(db, COLLECTIONS.RESERVATIONS, item.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error("Cette réservation a été supprimée.");
    const latest = mapReservation(snapshot);
    const cafChanged = ["cafOrSecu", "qf"].some((key) => ("legal." + key) in fields && latest[key] !== item[key]);
    if (cafChanged || latest.status !== item.status || latest.archived ||
      ("finalPrice" in fields && (quoteVersion(latest.raw) !== quoteVersion(item.raw) || latest.alreadyPaid !== item.alreadyPaid))) {
      throw new Error("Ce dossier vient de changer. Actualisez les réservations avant de réessayer.");
    }
    transaction.update(ref, fields);
    for (const entry of activity) {
      transaction.set(doc(activityRef(item.id)), operatorActivity(user, entry.type, entry.summary));
    }
  });
}

function PanelTarifTab({ item, onSave, onGoToEmail, trackActivity }) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const saved = readReservationQuote(item.raw);
  const childCount = reservationChildCount(item);
  const suggestedRate = Math.round((1 - siblingDiscountFactor(childCount)) * 100);
  // Code promo saisi par la famille : en pourcentage, il se cumule avec la remise fratrie sur le prix du séjour.
  // Code saisi à la demande : relu tel quel, même si l'offre est terminée depuis.
  const promo = describePromoCode(item.promoCode);
  const promoSuggestion = promo && (promo.kind === "percent"
    ? {
      kind: "percent",
      value: Math.round((1 - (1 - suggestedRate / 100) * (1 - promo.value / 100)) * 10000) / 100,
      detail: promo.code + (suggestedRate > 0 ? " + fratrie " + suggestedRate + " %" : ""),
    }
    : { kind: "amount", value: promo.value, detail: promo.code });
  const perChild = item.basePricePerChildMax || item.basePricePerChildMin || null;
  const [stay, setStay] = useState(String(saved?.baseStayPrice ?? (perChild == null ? item.requestedPrice ?? "" : Math.round(perChild * childCount * 100) / 100)));
  const [transport, setTransport] = useState(String(item.transportFee ?? ""));
  const [discountKind, setDiscountKind] = useState(saved?.discount?.kind || "none");
  const [discountValue, setDiscountValue] = useState(String(saved?.discount?.value ?? ""));
  const [discountReason, setDiscountReason] = useState(saved?.discount?.reason || "");
  const [discountDetail, setDiscountDetail] = useState(saved?.discount?.detail || "");
  // Presque toujours : famille seule ou famille + CAF. Les autres financeurs restent une option discrète.
  const [initialFunders] = useState(() => readFunders(item.raw?.payment).map((funder) => ({
    ...funder, amount: String(funder.amount || ""), paid: funder.paid ? String(funder.paid) : "",
  })));
  const firstCaf = initialFunders.find((funder) => funder.kind === "caf");
  const [caf, setCaf] = useState(() => firstCaf || { id: "caf", kind: "caf", label: "", amount: "", paid: "" });
  const [others, setOthers] = useState(() => initialFunders.filter((funder) => funder !== firstCaf));
  const funders = [caf, ...others];
  const quote = calculateReservationQuote({ stay, transport, discountKind, discountValue, discountReason, discountDetail, funders });
  const paid = item.alreadyPaid || 0;
  const due = quote.error ? null : Math.max(Math.round((quote.familyTotal - paid) * 100) / 100, 0);
  const updateOther = (id, field, value) => setOthers((list) => list.map((funder) => (funder.id === id ? { ...funder, [field]: value } : funder)));
  const addOther = () => setOthers((list) => [...list, { id: `structure-${Date.now().toString(36)}`, kind: "structure", label: "", amount: "", paid: "" }]);

  const save = async (openEmail) => {
    if (quote.error || saving) return;
    setSaving(true);
    try {
      const breakdown = { baseStayPrice: quote.baseStayPrice, discount: quote.discount };
      const paymentStatus = due === 0 ? "paid" : paid > 0 ? "in_progress" : "not_paid";
      const payment = {
        totalPrice: quote.total,
        validatedPrice: quote.total,
        priceStatus: "validated",
        quote: breakdown,
        funders: quote.funders,
        cafEligible: quote.cafEligible,
        cafAmount: quote.cafEligible ? quote.cafAmount : null,
        resteACharge: quote.familyTotal,
        remainingValue: due,
        paymentStatus,
      };
      const raw = {
        ...item.raw,
        finalPrice: quote.total,
        payment: { ...item.raw?.payment, ...payment },
        transport: { ...item.raw?.transport, fee: quote.transport },
      };
      const changed = quoteVersion(raw) !== quoteVersion(item.raw);
      const summary = [
        "Tarif validé à " + fmtCur(quote.total),
        quote.discount ? discountLabel(quote.discount) + " (− " + fmtCur(quote.discount.amount) + ")" : "",
        ...quote.funders.map((funder) => funderLabel(funder) + " " + fmtCur(funder.amount)),
      ].filter(Boolean).join(" · ");

      await saveReservationChange(item, {
        finalPrice: quote.total,
        "transport.fee": quote.transport,
        ...Object.fromEntries(Object.entries(payment).map(([field, value]) => ["payment." + field, value])),
        updatedAt: serverTimestamp(),
      }, currentUser, trackActivity && changed ? [{ type: "price", summary }] : []);

      onSave({
        ...item, raw, finalPrice: quote.total, totalPrice: quote.total, transportFee: quote.transport,
        cafEligible: payment.cafEligible, cafAmount: payment.cafAmount, resteACharge: quote.familyTotal,
        remainingValue: due, paymentStatus,
      });
      showToast("Tarif enregistré", "success");
      if (openEmail) onGoToEmail();
    } catch (error) {
      showToast(error.message || "Impossible d’enregistrer le tarif", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rp-tarif-tab">
      <div className="rp-price-calc">
        <h2 className="rp-price-calc-title">Construire le devis</h2>
        <p className="crm-hint">{item.sejourName} · {childCount} enfant{childCount > 1 ? "s" : ""}</p>
        <div className="rp-price-calc-grid">
          <label className="rp-email-label">
            <span>Prix du séjour avant remise (€)</span>
            <input className="dash-input" type="number" min="0" step="0.01" value={stay} onChange={(e) => setStay(e.target.value)} />
          </label>
          <label className="rp-email-label">
            <span>Transport (€)</span>
            <input className="dash-input" type="number" min="0" step="0.01" value={transport} onChange={(e) => setTransport(e.target.value)} />
          </label>
        </div>

        <div className="rp-price-calc-grid">
          <label className="rp-email-label">
            <span>Remise commerciale</span>
            <select className="dash-input" value={discountKind} onChange={(e) => setDiscountKind(e.target.value)}>
              <option value="none">Aucune remise</option><option value="percent">Pourcentage</option><option value="amount">Montant fixe</option>
            </select>
          </label>
          {discountKind !== "none" && (
            <label className="rp-email-label">
              <span>{discountKind === "percent" ? "Pourcentage de remise (%)" : "Montant de la remise (€)"}</span>
              <input className="dash-input" type="number" min="0.01" max={discountKind === "percent" ? 100 : undefined} step="0.01" value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)} />
            </label>
          )}
          {discountKind !== "none" && (
            <label className="rp-email-label">
              <span>Motif de la remise</span>
              <select className="dash-input" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)}>
                <option value="">Choisir un motif</option>
                {Object.entries(DISCOUNT_REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          )}
          {discountKind !== "none" && DETAILED_REASONS.includes(discountReason) && (
            <label className="rp-email-label"><span>{discountReason === "promo" ? "Code promo (visible dans le devis)" : "Préciser le motif (visible dans le devis)"}</span>
              <input className="dash-input" value={discountDetail} maxLength={120} onChange={(e) => setDiscountDetail(e.target.value)} />
            </label>
          )}
        </div>
        {suggestedRate > 0 && discountKind === "none" && (
          <button type="button" className="dash-btn" onClick={() => {
            setDiscountKind("percent"); setDiscountValue(String(suggestedRate)); setDiscountReason("sibling");
          }}>Appliquer la remise fratrie de {suggestedRate} %</button>
        )}
        {promoSuggestion && discountKind === "none" && (
          <button type="button" className="dash-btn dash-btn-primary" onClick={() => {
            setDiscountKind(promoSuggestion.kind); setDiscountValue(String(promoSuggestion.value));
            setDiscountReason("promo"); setDiscountDetail(promoSuggestion.detail);
          }}>
            Appliquer le code {promo.code} ({promo.label}{promo.kind === "percent" && suggestedRate > 0 ? " + fratrie = -" + String(promoSuggestion.value).replace(".", ",") + " %" : ""})
          </button>
        )}

        <div className="rp-price-calc-grid">
          <label className="rp-email-label">
            <span>Aide CAF / VACAF (€) <em className="rp-optional">vide si aucune</em></span>
            <input className="dash-input" type="number" min="0" step="0.01" placeholder="0" value={caf.amount}
              onChange={(e) => setCaf((current) => ({ ...current, amount: e.target.value }))} />
          </label>
          {Number(caf.amount) > 0 && (
            <label className="rp-email-label">
              <span>Déjà versée par la CAF (€)</span>
              <input className="dash-input" type="number" min="0" step="0.01" placeholder="0" value={caf.paid}
                onChange={(e) => setCaf((current) => ({ ...current, paid: e.target.value }))} />
            </label>
          )}
        </div>

        {others.map((funder) => (
          <div key={funder.id} className="rp-funder-row">
            <select className="dash-input" aria-label="Type de financeur" value={funder.kind} onChange={(e) => updateOther(funder.id, "kind", e.target.value)}>
              {Object.entries(FUNDER_KINDS).filter(([key]) => key !== "caf" || funder.kind === "caf")
                .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <input className="dash-input" aria-label="Nom du financeur" value={funder.label} maxLength={80} placeholder="Nom (ASE 93, foyer…)"
              onChange={(e) => updateOther(funder.id, "label", e.target.value)} />
            <input className="dash-input" aria-label="Participation en euros" type="number" min="0" step="0.01" placeholder="Part €" value={funder.amount}
              onChange={(e) => updateOther(funder.id, "amount", e.target.value)} />
            <input className="dash-input" aria-label="Déjà reçu en euros" type="number" min="0" step="0.01" placeholder="Reçu €" value={funder.paid}
              onChange={(e) => updateOther(funder.id, "paid", e.target.value)} />
            <button type="button" className="rp-funder-remove" aria-label={"Retirer " + funderLabel(funder)}
              onClick={() => setOthers((list) => list.filter((entry) => entry.id !== funder.id))}>×</button>
          </div>
        ))}
        <button type="button" className="rp-link-btn" onClick={addOther}>+ Autre financeur (structure, ASE, CE…)</button>

        {quote.error ? <p className="crm-text-warning" role="status">{quote.error}</p> : (
          <div className="rp-price-calc-summary" aria-live="polite">
            <div className="rp-price-calc-summary-row"><span>Prix du séjour</span><span>{fmtCur(quote.netStayPrice)}</span></div>
            {!!quote.discount && <div className="rp-price-calc-summary-row is-sub"><span>dont {discountLabel(quote.discount)}</span><span>− {fmtCur(quote.discount.amount)}</span></div>}
            <div className="rp-price-calc-summary-row"><span>Prix du transport</span><span>{fmtCur(quote.transport)}</span></div>
            <div className="rp-price-calc-summary-row is-total"><span>Prix total</span><span>{fmtCur(quote.total)}</span></div>
            {quote.funders.length > 0 && <>
              <div className="rp-price-calc-summary-head"><span>Qui paie</span><span>Part</span><span>Payé</span><span>Reste</span></div>
              {quote.funders.map((funder) => (
                <div key={funder.id} className="rp-price-calc-summary-row is-split">
                  <span>{funderLabel(funder)}</span><span>{fmtCur(funder.amount)}</span><span>{fmtCur(funder.paid)}</span>
                  <span>{fmtCur(Math.round((funder.amount - funder.paid) * 100) / 100)}</span>
                </div>
              ))}
              <div className="rp-price-calc-summary-row is-split">
                <span>Famille</span><span>{fmtCur(quote.familyTotal)}</span><span>{fmtCur(paid)}</span><span>{fmtCur(due)}</span>
              </div>
            </>}
            {quote.funders.length === 0 && <div className="rp-price-calc-summary-row"><span>Déjà payé</span><span>{fmtCur(paid)}</span></div>}
            {quote.funders.length === 0 && <div className="rp-price-calc-summary-row"><span>Reste à payer</span><span>{fmtCur(due)}</span></div>}
          </div>
        )}

        <div className="rp-price-calc-actions">
          <button type="button" className="dash-btn" onClick={() => save(false)} disabled={saving || Boolean(quote.error)}>Enregistrer le tarif</button>
          <button type="button" className="dash-btn dash-btn-primary" onClick={() => save(true)} disabled={saving || Boolean(quote.error)}>
            {saving ? "Enregistrement…" : "Enregistrer et préparer l’email"}
          </button>
        </div>
      </div>
      <ReservationPayments item={item} onSave={onSave} />
    </div>
  );
}

function MessageComposer({ item, onGoToTarif, onSent, initialTemplate, initialChannel }) {
  const { showToast } = useToast();
  const [tplKey, setTplKey] = useState(initialTemplate);
  const [channel, setChannel] = useState(initialChannel);
  const phone = whatsappPhone(item.phone);
  const byWhatsApp = channel === "whatsapp";
  const [askCaf, setAskCaf] = useState(false);
  const lastAttempt = useRef(null);
  const [sending, setSending] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [stripeLink, setStripeLink] = useState("");
  const [depositLink, setDepositLink] = useState("");
  const [payOnceEnabled, setPayOnceEnabled] = useState(false);
  const [installmentsEnabled, setInstallmentsEnabled] = useState(false);
  const [depositEnabled, setDepositEnabled] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState("3");

  const priceTxt = fmtCur(item.finalPrice ?? item.requestedPrice);
  const nom = item.nom !== "—" ? item.nom.split(" ")[0] : "Madame/Monsieur";

  // Le prix est défini une seule fois dans l'onglet Tarif ; l'email se base uniquement sur les valeurs enregistrées.
  const saved = readReservationQuote(item.raw);
  const isPriceDefined = Boolean(saved);
  const transportAmountNum = saved?.transport || 0;
  const sejourPriceNum = saved?.baseStayPrice || 0;
  const discount = saved?.discount;
  const totalNum = saved?.total || 0;
  const funders = saved?.funders || [];
  const alreadyPaid = item.alreadyPaid || 0;
  const resteACharge = saved?.familyTotal || 0;
  const amountDueNow = Math.max(Number((resteACharge - alreadyPaid).toFixed(2)), 0);
  const installmentsCountNum = Math.max(Math.round(Number(installmentsCount)) || 0, 2);
  const needsCaf = cafFieldsNeeded({ qf: item.qf, cafOrSecu: item.cafOrSecu });
  const isFinancialEmail = tplKey === "suite_reservation" || tplKey === "payment_failed";
  const isPaymentFailedEmail = tplKey === "payment_failed";

  const initFromTpl = (key) => {
    const t = EMAIL_TEMPLATES.find(x => x.key === key) || EMAIL_TEMPLATES[0];
    return {
      subject: t.subject(nom, item.sejourName, item.numeroDeReservation, priceTxt),
      body:    t.body(nom, item.sejourName, item.numeroDeReservation, priceTxt),
    };
  };

  const [to, setTo]         = useState(item.email !== "—" ? item.email : "");
  const canAskCaf = !item.archived && ["pending", "waitlist"].includes(item.status) && (needsCaf.qf || needsCaf.number)
    && (byWhatsApp ? Boolean(phone) : item.email !== "—" && to.trim().toLowerCase() === item.email.trim().toLowerCase());
  const includeCaf = canAskCaf && askCaf;
  const pricingVersion = quoteEmailVersion(item.raw);
  const [subject, setSubject] = useState(() =>
    EMAIL_TEMPLATES.find(t => t.key === initialTemplate).subject(nom, item.sejourName));
  const [body, setBody]       = useState(() => initFromTpl(initialTemplate).body);
  const [introText, setIntroText] = useState(
    `Voici le récapitulatif financier de votre réservation pour le séjour "${item.sejourName}".`
  );

  // L'email "Suite réservation" est rendu en HTML (devis + RIB + boutons) : le texte
  // libre (introText) et les valeurs chiffrées sont combinés à la volée, pas de snapshot
  // à rafraîchir manuellement — l'aperçu reflète toujours l'état courant.
  const quoteDetails = {
    nom, sejour: item.sejourName, ref: item.numeroDeReservation, introText,
    sejourPriceNum, transportAmountNum, totalNum, funders, resteACharge,
    alreadyPaid, amountDueNow, discount,
    link: stripeLink, installmentsEnabled, installmentsCount: installmentsCountNum, depositLink,
    priceDefined: isPriceDefined,
    paymentFailed: isPaymentFailedEmail,
  };
  const quoteHtml = buildSuiteEmailHtml(quoteDetails);
  const whatsappText = isFinancialEmail ? buildSuiteWhatsAppText(quoteDetails) : body;

  const applyTpl = (key) => {
    setTplKey(key);
    if (key === "suite_reservation" || key === "payment_failed") {
      setSubject(EMAIL_TEMPLATES.find(t => t.key === key).subject(nom, item.sejourName));
      setIntroText(key === "payment_failed"
        ? `Nous revenons vers vous concernant votre réservation pour le séjour "${item.sejourName}". Le prélèvement par carte bancaire n'a pas fonctionné ; vous pouvez régler le solde restant ci-dessous, en une fois ou en plusieurs fois.`
        : `Voici le récapitulatif financier de votre réservation pour le séjour "${item.sejourName}".`
      );
      return;
    }
    const { subject: s, body: b } = initFromTpl(key);
    setSubject(s);
    setBody(b);
  };

  const generateStripeLink = async (mode, opts = {}) => {
    const installmentsOn = opts.installmentsOn ?? installmentsEnabled;
    const amount = mode === "deposit" ? 100 : amountDueNow;
    if (mode !== "deposit" && (!isPriceDefined || !amount || amount <= 0)) {
      showToast("Définissez d'abord le prix dans l'onglet Tarif", "warning");
      return false;
    }
    setGeneratingLink(true);
    try {
      const res = await fetch("/api/create-stripe-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenUnique: item.tokenUnique,
          amount,
          currency: "eur",
          sejourTitle: item.sejourName,
          ageGroup: item.sejourAgeGroup,
          startDate: item.sejourStartDate,
          endDate: item.sejourEndDate,
          transportFee: transportAmountNum,
          insuranceOpted: item.insuranceFee > 0,
          paymentOption: mode === "deposit" ? "deposit" : "oneTime",
          installments: mode === "full" && installmentsOn ? installmentsCountNum : undefined,
          customer_email: item.email !== "—" ? item.email : undefined,
          metadata: {
            numeroDeReservation: item.numeroDeReservation,
            ...(mode === "deposit" ? { paymentType: "deposit" } : {}),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error();
      if (!isFinancialEmail) {
        setTplKey("suite_reservation");
        setSubject(EMAIL_TEMPLATES.find(t => t.key === "suite_reservation").subject(nom, item.sejourName));
      }
      if (mode === "deposit") setDepositLink(data.url);
      else setStripeLink(data.url);
      return true;
    } catch {
      showToast("Erreur lors de la génération du lien Stripe", "error");
      return false;
    } finally {
      setGeneratingLink(false);
    }
  };

  const togglePayOnce = async (checked) => {
    setPayOnceEnabled(checked);
    if (checked) {
      setInstallmentsEnabled(false);
      setStripeLink("");
      const ok = await generateStripeLink("full", { installmentsOn: false });
      if (!ok) setPayOnceEnabled(false);
    } else {
      setStripeLink("");
    }
  };

  const toggleInstallments = async (checked) => {
    setInstallmentsEnabled(checked);
    if (checked) {
      setPayOnceEnabled(false);
      setStripeLink("");
      const ok = await generateStripeLink("full", { installmentsOn: true });
      if (!ok) setInstallmentsEnabled(false);
    } else {
      setStripeLink("");
    }
  };

  const toggleDeposit = async (checked) => {
    setDepositEnabled(checked);
    if (checked) {
      const ok = await generateStripeLink("deposit");
      if (!ok) setDepositEnabled(false);
    } else {
      setDepositLink("");
    }
  };

  const refreshInstallmentsLink = () => {
    if (installmentsEnabled) generateStripeLink("full", { installmentsOn: true });
  };

  const send = async () => {
    if (!to.trim() || !subject.trim() || (!isFinancialEmail && !body.trim())) { showToast("Remplissez tous les champs", "warning"); return; }
    if (generatingLink || sending) return;
    const payload = {
      reservationId: item.id, template: EMAIL_TEMPLATES.find((template) => template.key === tplKey)?.label,
      to: to.trim(), subject, includeCaf,
      ...(isFinancialEmail ? { bodyHtml: quoteHtml, pricingVersion } : { body }),
    };
    const fingerprint = JSON.stringify(payload);
    if (lastAttempt.current?.fingerprint !== fingerprint) lastAttempt.current = { fingerprint, id: crypto.randomUUID() };
    setSending(true);
    try {
      const res = await dashboardFetch("/api/send-admin-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: lastAttempt.current.id }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      showToast(result.warning || "Email envoyé", result.warning ? "warning" : "success");
      lastAttempt.current = null;
      onSent?.();
    } catch (error) {
      showToast(error.message || "Erreur lors de l’envoi", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rp-email-composer">
      <div className="rp-tpl-grid" role="group" aria-label="Canal d’envoi">
        <button type="button" className={`rp-tpl-chip${!byWhatsApp ? " is-active" : ""}`} aria-pressed={!byWhatsApp} onClick={() => setChannel("email")}>E-mail</button>
        <button type="button" className={`rp-tpl-chip${byWhatsApp ? " is-active" : ""}`} aria-pressed={byWhatsApp} onClick={() => setChannel("whatsapp")}>WhatsApp</button>
      </div>
      <div className="rp-tpl-grid" role="group" aria-label="Modèle de message">
        {EMAIL_TEMPLATES.filter((template) => !template.statuses || template.statuses.includes(item.status)).map(t => (
          <button key={t.key} type="button"
            className={`rp-tpl-chip${tplKey === t.key ? " is-active" : ""}`}
            onClick={() => applyTpl(t.key)}>{t.label}</button>
        ))}
      </div>

      {isFinancialEmail && (
        <div className="rp-price-calc">
          <div className="rp-price-calc-title">
            {isPaymentFailedEmail ? "Relance paiement CB échoué" : "Devis enregistré"}
          </div>

          {!isPriceDefined ? (
            <div className="rp-price-calc-summary" style={{ borderTop: "none", paddingTop: 0 }}>
              <p style={{ margin: "0 0 8px", fontSize: 12.5, color: "var(--dash-muted)" }}>
                Le prix du séjour n'a pas encore été défini. Vous pouvez tout de même envoyer un lien d'acompte de 100€ ci-dessous.
              </p>
              <button type="button" className="dash-btn" onClick={onGoToTarif}>
                Définir le prix dans l'onglet Tarif →
              </button>
            </div>
          ) : (
            <div className="rp-price-calc-summary" style={{ borderTop: "none", paddingTop: 0 }}>
              <div className="rp-price-calc-summary-row"><span>{discount ? "Séjour avant remise" : "Prix du séjour"}</span><span>{fmtCur(sejourPriceNum)}</span></div>
              {discount && <div className="rp-price-calc-summary-row"><span>{discountLabel(discount)}</span><span>− {fmtCur(discount.amount)}</span></div>}
              <div className="rp-price-calc-summary-row"><span>Transport</span><span>{fmtCur(transportAmountNum)}</span></div>
              <div className="rp-price-calc-summary-row"><span>Prix total</span><span>{fmtCur(totalNum)}</span></div>
              {funders.map((funder) => (
                <div key={funder.id} className="rp-price-calc-summary-row"><span>Pris en charge : {funderLabel(funder)}</span><span>− {fmtCur(funder.amount)}</span></div>
              ))}
              <div className="rp-price-calc-summary-row"><span>Reste à charge de la famille</span><span>{fmtCur(resteACharge)}</span></div>
              {alreadyPaid > 0 && (
                <div className="rp-price-calc-summary-row"><span>Déjà réglé</span><span>− {fmtCur(alreadyPaid)}</span></div>
              )}
              <div className="rp-price-calc-summary-row is-total"><span>À régler maintenant</span><span>{fmtCur(amountDueNow)}</span></div>
            </div>
          )}

          <div className="rp-price-calc-checkbox-group">
            <label className="rp-price-calc-checkbox">
              <input type="checkbox" checked={payOnceEnabled} disabled={!isPriceDefined || generatingLink}
                onChange={e => togglePayOnce(e.target.checked)} />
              Paiement en une fois{isPriceDefined ? ` (${fmtCur(amountDueNow)})` : ""}
            </label>

            <label className="rp-price-calc-checkbox">
              <input type="checkbox" checked={installmentsEnabled} disabled={!isPriceDefined || generatingLink}
                onChange={e => toggleInstallments(e.target.checked)} />
              Paiement en plusieurs fois
            </label>
            {installmentsEnabled && (
              <label className="rp-email-label" style={{ marginLeft: 26 }}>
                <span>Nombre de fois</span>
                <input className="dash-input" type="number" min="2" max="12" value={installmentsCount}
                  onChange={e => setInstallmentsCount(e.target.value)}
                  onBlur={refreshInstallmentsLink}
                  style={{ maxWidth: 100 }} />
                <span style={{ fontSize: 11, fontWeight: 400, color: "var(--dash-muted)" }}>
                  Soit {fmtCur(amountDueNow / installmentsCountNum)} / mois — abonnement Stripe avec prélèvement mensuel automatique
                </span>
              </label>
            )}

            <label className="rp-price-calc-checkbox">
              <input type="checkbox" checked={depositEnabled} disabled={generatingLink}
                onChange={e => toggleDeposit(e.target.checked)} />
              Proposer en plus un acompte de 100€ (second choix)
            </label>
          </div>

          {generatingLink && <p className="rp-link-status">Génération du lien…</p>}
          {!generatingLink && (stripeLink || depositLink) && (
            <p className="rp-link-status">
              {stripeLink && "✅ Lien de paiement généré"}
              {stripeLink && depositLink && " · "}
              {depositLink && "✅ Lien d'acompte généré"}
              {" — inséré dans l'aperçu ci-dessous."}
            </p>
          )}
        </div>
      )}

      {byWhatsApp ? <p className="crm-hint">Destinataire WhatsApp · {phone || "Téléphone manquant"}</p> : <>
      <label className="rp-email-label">
        <span>Destinataire</span>
        <input className="dash-input" type="email" value={to} onChange={e => setTo(e.target.value)} placeholder="email@exemple.com" />
      </label>
      <label className="rp-email-label">
        <span>Objet</span>
        <input className="dash-input" value={subject} onChange={e => setSubject(e.target.value)} />
      </label>
      </>}

      {canAskCaf && <div className="rp-price-calc crm-caf-option">
        <label className="rp-price-calc-checkbox">
          <input type="checkbox" checked={includeCaf} onChange={(event) => setAskCaf(event.target.checked)} />
          Demander les informations CAF manquantes
        </label>
        {includeCaf && <p className="crm-hint">La famille recevra un lien vers la rubrique « Mes informations CAF » de sa réservation.</p>}
      </div>}

      {isFinancialEmail ? (
        <>
          <label className="rp-email-label">
            <span>Message d'introduction (optionnel)</span>
            <textarea className="dash-input" rows={3} style={{ resize: "vertical", lineHeight: 1.6, fontFamily: "inherit" }}
              value={introText} onChange={e => setIntroText(e.target.value)} />
          </label>
        </>
      ) : (
        <label className="rp-email-label">
          <span>Message</span>
          <textarea className="dash-input" rows={10} style={{ resize: "vertical", lineHeight: 1.6, fontFamily: "inherit" }}
            value={body} onChange={e => setBody(e.target.value)} />
        </label>
      )}

      {(isFinancialEmail || includeCaf || byWhatsApp) && (
        <div className="rp-email-label">
          <span>{byWhatsApp ? "Aperçu du message WhatsApp" : "Aperçu de l’e-mail"}</span>
          {byWhatsApp ? <div className="rp-email-preview crm-whatsapp-preview">
            {whatsappText}{includeCaf && "\n\nAide CAF\n" + CAF_EMAIL_TEXT + "\nLien privé vers la réservation"}
          </div> : <div className="rp-email-preview" dangerouslySetInnerHTML={{
            __html: renderReservationEmailContent({ body, bodyHtml: isFinancialEmail ? quoteHtml : undefined, includeCaf }),
          }} />}
        </div>
      )}

      {byWhatsApp ? <ReservationWhatsAppActions reservationId={item.id} phone={phone} text={whatsappText}
        template={EMAIL_TEMPLATES.find((template) => template.key === tplKey)?.label}
        pricingVersion={isFinancialEmail ? pricingVersion : undefined} includeCaf={includeCaf} disabled={generatingLink || sending} onConfirmed={onSent} />
      : <button type="button" className="dash-btn dash-btn-primary rp-send-btn" onClick={send} disabled={sending || generatingLink}>
        {sending ? "Envoi en cours…" : (
          <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" stroke="currentColor">
            <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>{isFinancialEmail && isPriceDefined ? "Envoyer le devis" : "Envoyer l’e-mail"}</>
        )}
      </button>}
    </div>
  );
}

function DocumentsTab({ item, onSave }) {
  const { showToast } = useToast();
  const [docType, setDocType] = useState("convocation");
  const saved = item.raw?.familyConvocation || {};
  const [extra, setExtra] = useState({
    departureCity:       saved.departureCity || item.departureCity || "",
    returnCity:          saved.returnCity || item.returnCity || "",
    meetingPoint:        saved.meetingPoint || item.departureCity || "",
    meetingTime:         saved.meetingTime || "",
    departureTime:       saved.departureTime || "",
    trainType:           saved.trainType || "",
    trainNumber:         saved.trainNumber || "",
    returnTime:          saved.returnTime || "",
    returnMeetingPoint:  saved.returnMeetingPoint || item.returnCity || "",
    convoyeur:           saved.convoyeur || "",
    convoyeurPhone:      saved.convoyeurPhone || "",
    urgency:             saved.urgency || "ColoCrew — 06 87 91 68 97 / 06 11 91 37 64",
    toBring:             "Carte nationale d'identité ou passeport\nCarnet de santé\nOrdonnances médicales (si nécessaire)\nVêtements adaptés à la météo\nMaillot de bain, crème solaire\nArgent de poche",
    notes:               saved.notes || "",
    ...saved,
  });
  const [loadingTransport, setLoadingTransport] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [sending, setSending] = useState(false);

  const set = (k, v) => setExtra(p => ({ ...p, [k]: v }));

  useEffect(() => {
    let cancelled = false;
    const loadTransport = async () => {
      setLoadingTransport(true);
      try {
        const snap = await getDocs(collection(db, COLLECTIONS.TRANSPORTS));
        const assigned = snap.docs
          .map((transportDoc) => ({ id: transportDoc.id, ...transportDoc.data() }))
          .filter((transport) => (transport.passengers || []).some((passenger) => passenger.reservationId === item.id));
        const aller = assigned.find((transport) => transport.direction === "aller");
        const retour = assigned.find((transport) => transport.direction === "retour");
        if (cancelled || (!aller && !retour)) return;

        const allerPassenger = aller?.passengers?.find((passenger) => passenger.reservationId === item.id);
        const retourPassenger = retour?.passengers?.find((passenger) => passenger.reservationId === item.id);
        const routeEntryForCity = (transport, city, direction) => {
          const normalizedCity = normalizePlace(city);
          if (!transport || !normalizedCity) return null;
          for (const segment of [...(transport.segments || []), ...(transport.branches || [])]) {
            const endpoint = direction === "aller" ? segment.from : segment.to;
            if (normalizePlace(endpoint) === normalizedCity) return { segment, stop: null };
            const stop = (segment.stops || []).find((candidate) =>
              normalizePlace(candidate.city) === normalizedCity
            );
            if (stop) return { segment, stop };
          }
          return null;
        };
        const allerEntry = routeEntryForCity(aller, allerPassenger?.pickupCity || item.departureCity, "aller");
        const retourEntry = routeEntryForCity(retour, retourPassenger?.pickupCity || item.returnCity, "retour");
        const allerSegment = allerEntry?.segment || aller?.segments?.[0];
        const allerStop = allerEntry?.stop || null;
        const retourSegment = retourEntry?.segment || retour?.segments?.at(-1);
        const retourStop = retourEntry?.stop || null;
        const convoyeur = convoyageLeadForSegment(aller, allerSegment);

        setExtra((current) => ({
          ...current,
          departureCity: saved.departureCity || allerPassenger?.pickupCity || item.departureCity || current.departureCity,
          returnCity: saved.returnCity || retourPassenger?.pickupCity || item.returnCity || current.returnCity,
          meetingPoint: saved.meetingPoint || (allerStop && !isRoadTransportMode(allerSegment?.mode) ? STAGE_QUAI_RDV : allerStop?.meetingPoint) || allerSegment?.meetingPoint || current.meetingPoint,
          meetingTime: saved.meetingTime || (allerStop ? allerStop.meetingTime || "" : allerSegment?.meetingTime || current.meetingTime),
          departureTime: saved.departureTime || allerStop?.departureTime || allerSegment?.departureTime || current.departureTime,
          trainType: saved.trainType || allerStop?.mode || allerSegment?.mode || current.trainType,
          trainNumber: saved.trainNumber || allerStop?.number || allerSegment?.number || current.trainNumber,
          returnMeetingPoint: saved.returnMeetingPoint || (retourStop && !isRoadTransportMode(retourSegment?.mode) ? STAGE_QUAI_RDV : retourStop?.meetingPoint) || retourSegment?.meetingPoint || current.returnMeetingPoint,
          returnTime: saved.returnTime || retourStop?.arrivalTime || retourSegment?.arrivalTime || current.returnTime,
          convoyeur: convoyeur?.name || saved.convoyeur || current.convoyeur,
          convoyeurPhone: convoyeur?.phone || saved.convoyeurPhone || current.convoyeurPhone,
        }));
      } catch (error) {
        console.error(error);
        showToast("Impossible de récupérer automatiquement le trajet", "warning");
      } finally {
        if (!cancelled) setLoadingTransport(false);
      }
    };
    loadTransport();
    return () => { cancelled = true; };
  }, [item.id]);

  const saveDraft = async () => {
    setSavingDraft(true);
    try {
      await updateDoc(doc(db, COLLECTIONS.RESERVATIONS, item.id), {
        familyConvocation: extra,
        updatedAt: serverTimestamp(),
      });
      onSave?.({ ...item, raw: { ...item.raw, familyConvocation: extra } });
      showToast("Convocation enregistrée", "success");
    } catch (error) {
      console.error(error);
      showToast("Erreur lors de l’enregistrement", "error");
    } finally {
      setSavingDraft(false);
    }
  };

  const openDoc = () => {
    const html = docType === "convocation"
      ? buildConvocationHTML(item, extra)
      : buildConvoyageHTML(item, extra);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank", "width=900,height=760");
    if (!win) {
      URL.revokeObjectURL(url);
      showToast("Le navigateur a bloqué l’ouverture du document", "warning");
      return;
    }
    win.focus();
    setTimeout(() => {
      win.print();
      URL.revokeObjectURL(url);
    }, 800);
  };

  const familyConvocationBody = () => {
    const childFirstName = item.children?.[0]?.firstName || item.childName || "votre enfant";
    const trainLabel = [extra.trainType, extra.trainNumber].filter(Boolean).join(" ");
    const reminderLines = reservationTransportReminderLines(extra).join("\n");
    const trainLines = [
      trainLabel ? `Train : ${trainLabel}` : null,
      extra.departureTime ? `Départ prévu : ${extra.departureTime}` : null,
      extra.returnTime ? `Retour / arrivée prévue : ${extra.returnTime}` : null,
    ].filter(Boolean).join("\n");
    return `Bonjour ${item.nom},

Vous trouverez en pièce jointe la convocation de transport de ${childFirstName} pour le séjour « ${item.sejourName} ».

${trainLines ? `${trainLines}\n\n` : ""}Merci de vérifier les horaires et le point de rendez-vous.

À prévoir :
${reminderLines}

La décharge de responsabilité est également jointe.

En cas de question ou d'empêchement, contactez-nous rapidement.

Cordialement,
L'équipe ColoCrew`;
  };

  const pdfName = `Convocation-${item.numeroDeReservation || item.id}.pdf`;
  const downloadFamilyConvocation = async () => {
    try {
      const bytes = await buildConvocationPdf(item, extra);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = pdfName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      showToast("Impossible de télécharger la convocation", "error");
    }
  };

  const sendFamilyConvocation = async () => {
    if (!item.email || item.email === "—") {
      showToast("Aucune adresse email famille", "warning");
      return;
    }
    setSending(true);
    try {
      const pdfBytes = await buildConvocationPdf(item, extra);
      const response = await dashboardFetch("/api/send-admin-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationId: item.id,
          requestId: crypto.randomUUID(),
          template: "Convocation transport",
          to: item.email,
          subject: `ColoCrew — Convocation transport ${item.sejourName}`,
          attachment: {
            filename: pdfName,
            contentBase64: bytesToBase64(pdfBytes),
            contentType: "application/pdf",
          },
          body: familyConvocationBody(),
          includeDecharge: true,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
      await updateDoc(doc(db, COLLECTIONS.RESERVATIONS, item.id), {
        familyConvocation: extra,
        familyConvocationSentAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(`Convocation envoyée à ${item.email}`, "success");
    } catch (error) {
      console.error(error);
      showToast("Erreur lors de l’envoi de la convocation", "error");
    } finally {
      setSending(false);
    }
  };

  const isConvoc = docType === "convocation";
  const dossierChildren = reservationChildren(item.raw);
  const downloadDossier = async (index) => {
    try {
      await downloadRegistrationDossier(item.raw, index);
    } catch (error) {
      console.error(error);
      showToast("Impossible de créer le dossier d’inscription", "error");
    }
  };

  return (
    <div className="rp-docs-tab">
      {/* Dossier d'inscription pré-rempli avec les informations de la réservation */}
      <div className="rp-doc-fields">
        <div className="rp-doc-section-title">Dossier d’inscription pré-rempli</div>
        {dossierChildren.length === 0 ? (
          <p style={{ fontSize: 13, color: "var(--dash-muted)" }}>Aucun enfant dans cette réservation.</p>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {dossierChildren.map((child, index) => (
              <button key={index} type="button" className="dash-btn dash-btn-secondary" onClick={() => downloadDossier(index)}>
                Télécharger le dossier{dossierChildren.length > 1 ? " de " + ([child.firstName, child.lastName].filter(Boolean).join(" ") || "l’enfant " + (index + 1)) : ""}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Doc type selector */}
      <div className="rp-doc-type-row">
        <button type="button" className={`rp-doc-type-btn${isConvoc ? " is-active" : ""}`} onClick={() => setDocType("convocation")}>
          <span className="rp-doc-type-icon">📋</span>
          <span>
            <strong>Convocation</strong>
            <small>Lettre de convocation au départ</small>
          </span>
        </button>
        <button type="button" className={`rp-doc-type-btn${!isConvoc ? " is-active" : ""}`} onClick={() => setDocType("convoyage")}>
          <span className="rp-doc-type-icon">🚌</span>
          <span>
            <strong>Bon de convoyage</strong>
            <small>Document de prise en charge transport</small>
          </span>
        </button>
      </div>

      {/* Common fields */}
      <div className="rp-doc-fields">
        <div className="rp-doc-section-title">
          Informations de transport {loadingTransport ? "— récupération du trajet…" : "— préremplies depuis le trajet"}
        </div>
        <div className="rp-doc-grid">
          <label className="rp-edit-field">
            <span>Ville de départ</span>
            <input className="dash-input" value={extra.departureCity} onChange={e => set("departureCity", e.target.value)} placeholder="ex : Paris" />
          </label>
          <label className="rp-edit-field">
            <span>Ville de retour</span>
            <input className="dash-input" value={extra.returnCity} onChange={e => set("returnCity", e.target.value)} placeholder="ex : Paris" />
          </label>
          <label className="rp-edit-field">
            <span>Point de RDV départ</span>
            <input className="dash-input" value={extra.meetingPoint} onChange={e => set("meetingPoint", e.target.value)} placeholder="ex : Gare du Nord, voie 3" />
          </label>
          <label className="rp-edit-field">
            <span>Heure de RDV famille</span>
            <input className="dash-input" type="time" value={extra.meetingTime} onChange={e => set("meetingTime", e.target.value)} />
          </label>
          <label className="rp-edit-field">
            <span>Heure de départ</span>
            <input className="dash-input" type="time" value={extra.departureTime} onChange={e => set("departureTime", e.target.value)} />
          </label>
          <label className="rp-edit-field">
            <span>Train / car</span>
            <input className="dash-input" value={extra.trainType} onChange={e => set("trainType", e.target.value)} placeholder="TGV, TER, car…" />
          </label>
          <label className="rp-edit-field">
            <span>Numéro</span>
            <input className="dash-input" value={extra.trainNumber} onChange={e => set("trainNumber", e.target.value)} placeholder="N° train / car" />
          </label>
          {!isConvoc && (
            <label className="rp-edit-field">
              <span>Point de RDV retour</span>
              <input className="dash-input" value={extra.returnMeetingPoint} onChange={e => set("returnMeetingPoint", e.target.value)} placeholder="ex : Gare du Nord" />
            </label>
          )}
          <label className="rp-edit-field">
            <span>Heure de retour</span>
            <input className="dash-input" type="time" value={extra.returnTime} onChange={e => set("returnTime", e.target.value)} />
          </label>
        </div>

        {!isConvoc && (
          <>
            <div className="rp-doc-section-title">Convoyeur</div>
            <div className="rp-doc-grid">
              <label className="rp-edit-field">
                <span>Nom du convoyeur</span>
                <input className="dash-input" value={extra.convoyeur} onChange={e => set("convoyeur", e.target.value)} placeholder="Prénom Nom" />
              </label>
              <label className="rp-edit-field">
                <span>Téléphone convoyeur</span>
                <input className="dash-input" value={extra.convoyeurPhone} onChange={e => set("convoyeurPhone", e.target.value)} placeholder="06..." />
              </label>
            </div>
            <label className="rp-edit-field" style={{ marginTop: 10 }}>
              <span>Contact d'urgence</span>
              <input className="dash-input" value={extra.urgency} onChange={e => set("urgency", e.target.value)} placeholder="Nom — téléphone" />
            </label>
          </>
        )}

        {isConvoc && (
          <>
            <div className="rp-doc-section-title">À apporter</div>
            <label className="rp-edit-field">
              <span style={{ display: "none" }}>Liste</span>
              <textarea className="dash-input" rows={5} style={{ resize: "vertical", lineHeight: 1.7 }}
                value={extra.toBring} onChange={e => set("toBring", e.target.value)} />
            </label>
          </>
        )}

        <div className="rp-doc-section-title">Notes complémentaires</div>
        <label className="rp-edit-field">
          <span style={{ display: "none" }}>Notes</span>
          <textarea className="dash-input" rows={3} style={{ resize: "vertical" }}
            value={extra.notes} onChange={e => set("notes", e.target.value)}
            placeholder="Informations supplémentaires à faire figurer sur le document…" />
        </label>
      </div>

      <button type="button" className="dash-btn dash-btn-primary rp-send-btn" onClick={openDoc}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" stroke="currentColor">
          <polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" />
        </svg>
        Générer &amp; Imprimer / PDF
      </button>
      <div className="rp-doc-actions">
        <button type="button" className="dash-btn" onClick={saveDraft} disabled={savingDraft}>
          {savingDraft ? "Enregistrement…" : "Enregistrer les compléments"}
        </button>
        <button type="button" className="dash-btn dash-btn-primary" onClick={sendFamilyConvocation} disabled={sending || loadingTransport}>
          {sending ? "Envoi en cours…" : `Envoyer le mail + PDF à ${item.email}`}
        </button>
      </div>
      <section className="rp-price-calc" aria-label="Convocation par WhatsApp">
        <h2 className="rp-price-calc-title">Convocation par WhatsApp</h2>
        <div className="dash-row-actions">
          <button type="button" className="dash-btn" disabled={loadingTransport} onClick={downloadFamilyConvocation}>Télécharger la convocation</button>
          <a className="dash-btn" href="/documents/decharge-responsabilite-colocrew.pdf" download>Télécharger la décharge</a>
        </div>
        <ReservationWhatsAppActions reservationId={item.id} phone={whatsappPhone(item.phone)} text={familyConvocationBody()}
          template="Convocation transport" disabled={loadingTransport || sending} attachments={[pdfName, "Décharge de responsabilité ColoCrew.pdf"]} />
      </section>
    </div>
  );
}

function NotesTab({ item, onSave, saving }) {
  const [notes, setNotes] = useState(item.notes || "");
  useEffect(() => setNotes(item.notes || ""), [item.notes]);

  return (
    <div className="rp-notes-tab">
      <p className="rp-notes-hint">Notes internes — visibles uniquement par l'équipe ColoCrew.</p>
      <textarea className="dash-input" rows={14} style={{ resize: "vertical", lineHeight: 1.6 }}
        value={notes} onChange={e => setNotes(e.target.value)}
        placeholder="Ajouter des notes, observations, suivi du dossier…" />
      <button type="button" className="dash-btn dash-btn-primary" style={{ marginTop: 8 }}
        onClick={() => onSave(notes)} disabled={saving || notes === (item.notes || "")}>
        {saving ? "Enregistrement…" : "Sauvegarder"}
      </button>
    </div>
  );
}

function ConvoyageInfoTab({ item }) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [assignments, setAssignments] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const snap = await getDocs(collection(db, COLLECTIONS.TRANSPORTS));
        const rows = reservationTransports(snap.docs.map((transportDoc) => ({ id: transportDoc.id, ...transportDoc.data() })), item.id)
          .map((transport) => {
            const passenger = (transport.passengers || []).find((entry) => entry.reservationId === item.id);
            const segment = findPassengerSegment(transport, passenger, item);
            const city = passengerTransportCity(transport, passenger, item);
            const staffIds = new Set(segment?.assignedStaffIds || []);
            const leadStaff = convoyageLeadForSegment(transport, segment);
            const staff = leadStaff ? [leadStaff] : (transport.staff || []).filter((member) => staffIds.has(member.id));
            const tickets = (transport.tickets || []).filter((ticket) =>
              ticket.segmentId === segment?.id
              && (
                !ticket.coveredReservationIds?.length
                || ticket.coveredReservationIds.includes(item.id)
                || ticket.missingReservationIds?.includes(item.id)
              )
            );
            return { transport, passenger, segment, city, staff, tickets };
          });
        if (!cancelled) setAssignments(rows);
      } catch (error) {
        console.error(error);
        showToast("Impossible de charger les informations de convoyage", "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [item.id, showToast]);

  if (loading) return <p className="dash-muted">Chargement du convoyage...</p>;
  if (!assignments.length) {
    return (
      <div className="rp-empty-state">
        <strong>Aucun trajet associe</strong>
        <span>Cette reservation n'est pas encore rattachee a un transport.</span>
      </div>
    );
  }

  return (
    <div className="rp-convoyage-tab">
      <p className="res27-readonly-note">Lecture seule — les trajets se modifient dans Convoyages.</p>
      {assignments.map(({ transport, segment, city, staff, tickets }) => (
        <article key={transport.id} className="rp-convoyage-card">
          <div className="rp-convoyage-head">
            <span className={`rp-convoyage-dir is-${transport.direction}`}>{transport.direction === "retour" ? "Retour" : "Aller"}</span>
            <strong>{transport.departureCity || "Départ"} &gt; {transport.arrivalCity || "Arrivée"}</strong>
            <small>{[fmtDate(transport.date), transport.week].filter(Boolean).join(" · ")}</small>
          </div>
          <div className="rp-convoyage-grid">
            <InfoRow label="Ville enfant" value={city || (transport.direction === "retour" ? item.returnCity : item.departureCity)} />
            <InfoRow label="Portion" value={segment ? `${segment.from || "-"} > ${segment.to || "-"}` : "A completer"} />
            <InfoRow label="Point RDV" value={segment?.meetingPoint || (segment?.stopType === "quai" ? "Sur le quai" : "") || "A completer"} />
            <InfoRow label="Heure RDV" value={segment?.meetingTime || ""} />
            <InfoRow label="Départ" value={segment?.departureTime || ""} />
            <InfoRow label="Arrivée" value={segment?.arrivalTime || ""} />
            <InfoRow label="Train" value={[segment?.mode, segment?.number].filter(Boolean).join(" ")} />
            <InfoRow label="Quai / voie" value={segment?.platform || ""} />
            <InfoRow label="Convoyeur" value={staff.length ? staff.map((member) => `${member.name || "Equipe"}${member.phone ? ` (${member.phone})` : ""}`).join(", ") : transport.convoyeur || ""} />
          </div>
          <div className="rp-convoyage-tickets">
            <strong>Billets</strong>
            {tickets.length ? tickets.map((ticket) => (
              <span key={ticket.id} className={`rp-convoyage-ticket${ticket.purchased ? " is-ok" : " is-missing"}`}>
                {ticket.purchased ? "Acheté" : "Manquant"} · {ticketSegmentLabelForReservation(ticket, transport.segments)} · {ticket.seats || 1} place{Number(ticket.seats || 1) > 1 ? "s" : ""}
              </span>
            )) : <span className="rp-convoyage-ticket is-missing">Aucun billet rattache a cette portion</span>}
          </div>
        </article>
      ))}
    </div>
  );
}

/** Status choices allowed from `current` (see RESERVATION_TRANSITIONS). */
function StatusOptions({ current, withIcons = false }) {
  const icons = { pending: "🟠", validated: "🟢", waitlist: "🟣", cancelled: "⚫" };
  return STATUS_ORDER
    .filter((status) => !current || canTransition(current, status))
    .map((status) => (
      <option key={status} value={status}>
        {withIcons ? `${icons[status]} ` : ""}{RESERVATION_STATUS_META[status].label}
      </option>
    ));
}

/** Session picker grouped by season then séjour. Free dates are no longer typed by hand. */
function SessionSelect({ sessions, value, onChange, currentLabel = "", placeholder = "— Choisir une session —" }) {
  const groups = useMemo(() => {
    const map = new Map();
    (sessions || []).forEach((session) => {
      const key = `${session.season} · ${session.sejourName}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(session);
    });
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0], "fr"));
  }, [sessions]);

  return (
    <select className="dash-input" value={value || ""} onChange={(event) => onChange(event.target.value)}>
      <option value="">{currentLabel || placeholder}</option>
      {groups.map(([label, entries]) => (
        <optgroup key={label} label={label}>
          {entries.map((session) => (
            <option key={session.id} value={session.id}>
              {session.week} · {formatDateRange(session.startDate, session.endDate)}{session.capacity ? ` · ${session.capacity} places` : ""}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function EditTab({ item, onSave, trackActivity, checkCapacity }) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    status:          item.status,
    sessionId:       item.sessionId || "",
    sejourId:        item.sejourId || "",
    nom:             item.nom !== "—" ? item.nom : "",
    email:           item.email !== "—" ? item.email : "",
    phone:           item.phone !== "—" ? item.phone : "",
    sejourName:      item.sejourName !== "—" ? item.sejourName : "",
    sejourStartDate: item.sejourStartDate?.slice(0, 10) || "",
    sejourEndDate:   item.sejourEndDate?.slice(0, 10)   || "",
    sejourAgeGroup:  item.sejourAgeGroup  || "",
    departureCity:   item.departureCity   || "",
    returnCity:      item.returnCity      || "",
    transportFee:    item.transportFee    !== null ? String(item.transportFee) : "",
    finalPrice:      item.finalPrice      !== null ? String(item.finalPrice) : "",
    cafOrSecu: item.cafOrSecu || "",
    qf:        String(item.qf ?? ""),
  });

  const originalCaf = useRef({ qf: form.qf, cafOrSecu: form.cafOrSecu }).current;
  const [children, setChildren] = useState(() =>
    (item.children?.length
      ? item.children
      : [{ firstName: item.childName || "", lastName: "", birthDate: "" }]
    ).map((c) => ({ firstName: c.firstName || "", lastName: c.lastName || "", birthDate: c.birthDate || "", birthPlace: c.birthPlace || "" })),
  );

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const setChild = (idx, key, val) =>
    setChildren((prev) => prev.map((c, i) => i === idx ? { ...c, [key]: val } : c));

  const catalog = useBookableSessions();
  const selectedSession = catalog.byId.get(form.sessionId) || null;
  const sejourForForm = catalog.sejours.find((sejour) => sejour.id === (selectedSession?.sejourId || form.sejourId))
    || catalog.sejours.find((sejour) => sejour.name === form.sejourName)
    || null;

  const chooseSession = (sessionId) => {
    const session = catalog.byId.get(sessionId);
    if (!session) return;
    const sejour = catalog.sejours.find((entry) => entry.id === session.sejourId);
    setForm((previous) => ({
      ...previous,
      sessionId: session.id,
      sejourId: session.sejourId,
      sejourName: session.sejourName,
      sejourStartDate: session.startDate,
      sejourEndDate: session.endDate,
      sejourAgeGroup: sejour?.ageGroups?.includes(previous.sejourAgeGroup) ? previous.sejourAgeGroup : (sejour?.ageGroups?.[0] || previous.sejourAgeGroup),
    }));
  };

  const save = async () => {
    if (form.status !== item.status && !canTransition(item.status, form.status)) {
      showToast("Ce changement de statut n'est pas prévu : repassez d'abord par « Demande reçue »", "warning");
      return;
    }
    if (form.status === "validated" && item.status !== "validated" && !checkCapacity(selectedSession?.id)) return;
    setSaving(true);
    try {
      const finalPrice   = Number(String(form.finalPrice).replace(",", "."));
      const transportFee = Number(String(form.transportFee).replace(",", "."));
      const qf = Number(String(form.qf).replace(",", "."));
      const hasFinalPrice = Number.isFinite(finalPrice) && finalPrice > 0;
      const alreadyPaid = Number(item.alreadyPaid || 0);
      const nextTransport = Number.isFinite(transportFee) && form.transportFee !== "" ? transportFee : null;
      const changedPrice = (hasFinalPrice ? finalPrice : null) !== (item.finalPrice || null) || (nextTransport || 0) !== (item.transportFee || 0);
      const aids = readFunders(item.raw?.payment).reduce((sum, funder) => sum + funder.amount, 0);
      const familyTotal = hasFinalPrice ? Math.max(Number((finalPrice - aids).toFixed(2)), 0) : null;
      const remainingValue = hasFinalPrice ? (changedPrice ? Math.max(Number((familyTotal - alreadyPaid).toFixed(2)), 0) : item.remainingValue) : null;
      const changedCaf = {
        ...(form.cafOrSecu !== originalCaf.cafOrSecu ? { cafOrSecu: form.cafOrSecu } : {}),
        ...(form.qf !== originalCaf.qf ? { qf: Number.isFinite(qf) && form.qf !== "" ? qf : null } : {}),
      };
      const nextPaymentStatus = !changedPrice || !hasFinalPrice
        ? (item.paymentStatus || "not_paid")
        : remainingValue === 0
          ? "paid"
          : alreadyPaid > 0
            ? "in_progress"
            : "not_paid";
      if (Object.keys(changedCaf).some((field) => String(item[field] ?? "") !== originalCaf[field])) {
        throw new Error("La famille a complété ses informations CAF. Rouvrez l’onglet avant de les modifier.");
      }
      const syncData = reservationDataForSync(item, {
        status: form.status,
        legalFirstName: form.nom.split(" ")[0] || form.nom,
        legalLastName: form.nom.split(" ").slice(1).join(" ") || "",
        email: form.email,
        phone: form.phone,
        sejourId: selectedSession?.sejourId,
        sessionId: selectedSession?.id,
        sejourName: form.sejourName,
        sejourStartDate: form.sejourStartDate,
        sejourEndDate: form.sejourEndDate,
        sejourAgeGroup: form.sejourAgeGroup,
        departureCity: form.departureCity,
        returnCity: form.returnCity,
      });

      const childrenPayload = children.map((c) => ({
        firstName:  c.firstName,
        lastName:   c.lastName,
        birthDate:  c.birthDate,
        birthPlace: c.birthPlace,
      }));
      const activity = [];
      if (trackActivity && form.status !== item.status) activity.push({ type: "status", summary: RESERVATION_STATUS_META[form.status].label });
      if (trackActivity && changedPrice) {
        activity.push({ type: "price", summary: hasFinalPrice ? "Prix validé à " + fmtCur(finalPrice) : "Prix à valider" });
      }
      await saveReservationChange(item, {
        status: form.status,
        ...(changedPrice ? {
          finalPrice: hasFinalPrice ? finalPrice : null,
          "payment.totalPrice": hasFinalPrice ? finalPrice : 0,
          "payment.validatedPrice": hasFinalPrice ? finalPrice : 0,
          "payment.priceStatus": hasFinalPrice ? "validated" : "estimated",
          "payment.remainingValue": remainingValue,
          "payment.paymentStatus": nextPaymentStatus,
          "payment.basePrice": hasFinalPrice ? finalPrice : (item.raw?.payment?.basePrice || 0),
          "payment.quote": null,
          "payment.resteACharge": familyTotal,
          "transport.fee": nextTransport,
        } : {}),
        "legal.firstName": form.nom.split(" ")[0] || form.nom,
        "legal.lastName":  form.nom.split(" ").slice(1).join(" ") || "",
        "legal.email": form.email,
        "legal.phone": form.phone,
        ...Object.fromEntries(Object.entries(changedCaf).map(([field, value]) => ["legal." + field, value])),
        // A catalog session rewrites the whole séjour block; an older file left on its
        // original dates keeps them untouched.
        ...(selectedSession
          ? sessionPatch(selectedSession, form.sejourAgeGroup)
          : { "sejour.ageGroup": form.sejourAgeGroup }),
        "transport.departureCity": form.departureCity,
        "transport.returnCity":    form.returnCity,
        "minor.children": childrenPayload,
        updatedAt: serverTimestamp(),
        ...(form.status === "validated" && item.status !== "validated" ? { validatedAt: serverTimestamp() } : {}),
      }, currentUser, activity);
      let syncFailed = false;
      if (form.status === "validated" || item.status === "validated") {
        try { await resyncReservationTransports(item.id, syncData); }
        catch (error) { console.error(error); syncFailed = true; }
      }
      const updatedDoc = await getDoc(doc(db, COLLECTIONS.RESERVATIONS, item.id));
      onSave({
        ...item,
        ...form,
        ...(updatedDoc.exists() ? mapReservation(updatedDoc) : {}),
        season: selectedSession?.season || item.season,
        sessionLabel: selectedSession ? sessionOptionLabel(selectedSession) : item.sessionLabel,
        week: selectedSession?.week || item.week,
        children: childrenPayload,
      });
      showToast(syncFailed ? "Dossier enregistré. La synchronisation des trajets a échoué." : "Modifications enregistrées", syncFailed ? "warning" : "success");
    } catch (err) {
      console.error(err);
      showToast(err.message || "Erreur lors de la sauvegarde", "error");
    } finally {
      setSaving(false);
    }
  };

  const F = ({ label, k, type = "text", placeholder = "" }) => (
    <label className="rp-edit-field">
      <span>{label}</span>
      <input className="dash-input" type={type} value={form[k]} onChange={e => set(k, e.target.value)} placeholder={placeholder} />
    </label>
  );

  return (
    <div className="rp-edit-tab">
      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Statut</div>
        <select className="dash-input" value={form.status} onChange={e => set("status", e.target.value)}>
          <StatusOptions current={item.status} />
        </select>
      </div>

      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Enfant{children.length > 1 ? "s" : ""}</div>
        {children.map((child, idx) => (
          <div key={idx} className="rp-edit-child-block">
            {children.length > 1 && <div className="rp-edit-child-num">Enfant {idx + 1}</div>}
            <div className="rp-edit-grid">
              <label className="rp-edit-field">
                <span>Prénom</span>
                <input className="dash-input" value={child.firstName} onChange={(e) => setChild(idx, "firstName", e.target.value)} />
              </label>
              <label className="rp-edit-field">
                <span>Nom</span>
                <input className="dash-input" value={child.lastName} onChange={(e) => setChild(idx, "lastName", e.target.value)} />
              </label>
              <label className="rp-edit-field">
                <span>Date de naissance</span>
                <input className="dash-input" type="date" value={child.birthDate} onChange={(e) => setChild(idx, "birthDate", e.target.value)} />
              </label>
              <label className="rp-edit-field">
                <span>Lieu de naissance</span>
                <input className="dash-input" value={child.birthPlace} onChange={(e) => setChild(idx, "birthPlace", e.target.value)} placeholder="Ville" />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Responsable légal</div>
        <div className="rp-edit-grid">
          <F label="Nom complet" k="nom" />
          <F label="Email" k="email" type="email" />
          <F label="Téléphone" k="phone" />
          <F label="N° CAF / Sécu" k="cafOrSecu" />
          <F label="Quotient familial (€)" k="qf" type="number" />
        </div>
      </div>

      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Séjour</div>
        <div className="rp-edit-grid">
          <label className="rp-edit-field rp-edit-span2">
            <span>Session</span>
            <SessionSelect
              sessions={catalog.sessions}
              value={selectedSession ? form.sessionId : ""}
              onChange={chooseSession}
              currentLabel={selectedSession ? "" : `${form.sejourName || "Séjour"} · ${formatDateRange(form.sejourStartDate, form.sejourEndDate) || "dates inconnues"} (hors catalogue)`}
            />
          </label>
          {sejourForForm?.ageGroups?.length > 0 ? (
            <label className="rp-edit-field">
              <span>Tranche d'âge</span>
              <select className="dash-input" value={form.sejourAgeGroup} onChange={e => set("sejourAgeGroup", e.target.value)}>
                <option value="">—</option>
                {sejourForForm.ageGroups.map(ag => <option key={ag} value={ag}>{ag}</option>)}
              </select>
            </label>
          ) : (
            <F label="Tranche d'âge" k="sejourAgeGroup" />
          )}
        </div>
      </div>

      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Transport</div>
        <div className="rp-edit-grid">
          <F label="Ville départ" k="departureCity" placeholder="ex : Paris" />
          <F label="Ville retour" k="returnCity" placeholder="ex : Paris" />
          <F label="Frais transport (€)" k="transportFee" type="number" />
        </div>
      </div>

      <div className="rp-edit-section">
        <div className="rp-edit-section-title">Prix final validé (€)</div>
        <input className="dash-input" type="number" min="0" value={form.finalPrice}
          onChange={e => set("finalPrice", e.target.value)} placeholder="ex : 890"
          style={{ borderColor: "rgba(184,51,106,0.35)", fontWeight: 700 }} />
      </div>

      <button type="button" className="dash-btn dash-btn-primary rp-send-btn" onClick={save} disabled={saving}>
        {saving ? "Enregistrement…" : "Sauvegarder les modifications"}
      </button>
    </div>
  );
}

/* ── Right panel ────────────────────────────────────────────────────────── */

const PANEL_TABS = [
  { key: "tarif",  label: "Tarif & devis" },
  { key: "info",   label: "Infos" },
  { key: "convoyage", label: "Convoyage" },
  { key: "docs",   label: "Documents" },
  { key: "email",  label: "Messages" },
  { key: "edit",   label: "Modifier" },
  { key: "notes",  label: "Notes" },
];

export function ReservationPanel({ item: externalItem, onClose, onSave, onDelete, onStatusChange, initialTab = "tarif", sessionState = null, fullPage = false, modal = false, occupancyFor }) {
  const { showToast } = useToast();
  const { currentUser, isAdmin, sections } = useAuth();
  const canEdit = isAdmin || sections.includes("reservations");
  const [item, setItem]         = useState(externalItem);
  const [panelTab, setPanelTab] = useState(initialTab);
  const [emailTemplate, setEmailTemplate] = useState("suite_reservation");
  const [messageChannel, setMessageChannel] = useState("email");
  const [saving, setSaving]     = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  // Fiche ouverte depuis le CRM : l'historique des échanges suit le dossier quel que soit son statut.
  const live = fullPage || modal;
  const trackActivity = live && canEdit && !item.archived;
  const openRequest = ["pending", "waitlist"].includes(item.status);
  const availableTabs = canEdit ? PANEL_TABS : PANEL_TABS.filter(({ key }) => ["info", "convoyage"].includes(key));
  const tabs = trackActivity ? [{ key: "history", label: "Historique" }, ...availableTabs] : availableTabs;
  const activeTab = tabs.some(({ key }) => key === panelTab) ? panelTab : "info";

  useEffect(() => setItem(externalItem), [externalItem]);
  const reservationId = externalItem.id;
  useEffect(() => {
    if (!live || !canEdit) return;
    return onSnapshot(doc(db, COLLECTIONS.RESERVATIONS, reservationId), (snapshot) => {
      if (!snapshot.exists()) return;
      const latest = mapReservation(snapshot);
      setItem((previous) => ({
        ...previous, qf: latest.qf, cafOrSecu: latest.cafOrSecu,
        raw: { ...previous.raw, legal: latest.raw.legal, crm: latest.raw.crm },
      }));
    }, () => {});
  }, [reservationId, live, canEdit]);

  const openEmail = (template = "suite_reservation", channel = "email") => {
    setEmailTemplate(template);
    setMessageChannel(channel);
    setPanelTab("email");
  };

  useEffect(() => {
    if (fullPage) return;
    const fn = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [onClose, fullPage]);

  // En modale, la liste derrière ne défile plus.
  useEffect(() => {
    if (!modal) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [modal]);

  const checkCapacity = (sessionId) => {
    const fill = (sessionId && occupancyFor ? occupancyFor({ id: sessionId }) : sessionState);
    if (!fill?.capacity || fill.validated + reservationChildCount(item) <= fill.capacity) return true;
    return window.confirm(`La session est complète (${fill.validated}/${fill.capacity} enfants validés). Valider quand même cette réservation ?`);
  };

  const updateStatus = async (newStatus) => {
    if (newStatus === item.status) return;
    if (!canTransition(item.status, newStatus)) {
      showToast("Changement de statut non prévu", "warning");
      return;
    }
    if (newStatus === "validated" && !checkCapacity()) return;
    // Une demande annulée garde son motif : il sert à comprendre les demandes perdues.
    let closeReason = "";
    if (newStatus === "cancelled" && ["pending", "waitlist"].includes(item.status)) {
      const answer = window.prompt(
        `Motif de l’annulation (facultatif) :\n${CANCEL_REASONS.map((reason, index) => `${index + 1}. ${reason}`).join("\n")}\n\nTapez un numéro ou un motif libre.`,
        "",
      );
      if (answer === null) return;
      const choice = Number(answer.trim());
      closeReason = (Number.isInteger(choice) && CANCEL_REASONS[choice - 1]) || answer.trim().slice(0, 200);
    }
    setChangingStatus(true);
    try {
      const syncData = reservationDataForSync(item, { status: newStatus });
      const statusSummary = RESERVATION_STATUS_META[newStatus].label + (closeReason ? ` · ${closeReason}` : "");
      await saveReservationChange(item, {
        status: newStatus, updatedAt: serverTimestamp(),
        ...(newStatus === "validated" ? { validatedAt: serverTimestamp() } : {}),
        ...(closeReason ? { "crm.closeReason": closeReason } : {}),
        // Une fois la demande close, plus de relance à faire.
        ...(newStatus === "validated" || newStatus === "cancelled" ? { "crm.nextFollowUpAt": "", "crm.nextFollowUpNote": "" } : {}),
      }, currentUser, trackActivity ? [{ type: "status", summary: statusSummary }] : []);
      const closing = newStatus === "validated" || newStatus === "cancelled";
      const crm = {
        ...(item.raw?.crm || {}),
        ...(closeReason ? { closeReason } : {}),
        ...(closing ? { nextFollowUpAt: "", nextFollowUpNote: "" } : {}),
      };
      const updated = { ...item, status: newStatus, raw: { ...(item.raw || {}), crm } };
      let syncedTransports;
      try {
        syncedTransports = await resyncReservationTransports(item.id, syncData);
      } catch (error) {
        console.error(error);
      }
      setItem(updated);
      onStatusChange(updated);
      if (syncedTransports == null) showToast("Statut enregistré. La synchronisation des trajets a échoué.", "warning");
      else showToast(newStatus === "validated" ? `Réservation validée, ${syncedTransports} trajet(s) synchronisé(s)` : `Statut : ${RESERVATION_STATUS_META[newStatus]?.label}`, "success");
    } catch (error) { showToast(error.message || "Erreur changement statut", "error"); }
    finally { setChangingStatus(false); }
  };

  const handleSave = (updated) => {
    setItem(updated);
    if (live && updated.status !== item.status) onStatusChange(updated);
    else onSave(updated);
  };

  // Le suivi (relance, responsable, dernier contact) vit dans `raw.crm`, relu par la liste.
  const handleCrmChange = (patch) => {
    const updated = { ...item, raw: { ...(item.raw || {}), crm: { ...(item.raw?.crm || {}), ...patch } } };
    setItem(updated);
    onSave(updated);
  };

  const handleSaveNotes = async (notes) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, COLLECTIONS.RESERVATIONS, item.id), { notes, updatedAt: serverTimestamp() });
      const updated = { ...item, notes };
      setItem(updated);
      onSave(updated);
      showToast("Notes sauvegardées", "success");
    } catch { showToast("Erreur sauvegarde", "error"); }
    finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!window.confirm("Supprimer définitivement cette réservation ?")) return;
    setDeleting(true);
    try { await onDelete(item.id); onClose(); }
    finally { setDeleting(false); }
  };

  const sc = RESERVATION_STATUS_META[item.status]?.color || "#94a3b8";
  const sejourLink = item.tokenUnique ? `/reservation/${item.tokenUnique}` : null;

  return (
    <section className={fullPage ? "crm-detail" : "res-panel"} aria-label="Fiche réservation">
      {fullPage && <button type="button" className="dash-btn crm-back" onClick={onClose}>Retour aux réservations</button>}
      {/* Header */}
      <div className="rp-header">
        <div className="rp-header-top">
          <div className="rp-avatar" style={{ background: `${sc}22`, color: sc }}>
            {(item.nom || "?")[0].toUpperCase()}
          </div>
          <div className="rp-header-info">
            {fullPage ? <h1 className="rp-header-name">{item.nom}</h1> : <div className="rp-header-name">{item.nom}</div>}
            <div className="rp-header-meta">
              {item.numeroDeReservation && <span className="rp-header-ref">{item.numeroDeReservation}</span>}
              <span className="rp-header-date">{fmt(item.dateMs)}</span>
              <span className="rp-header-sejour">{item.sessionLabel || (item.sejourName !== "—" ? item.sejourName : "")}</span>
            </div>
          </div>
          {!fullPage && <button type="button" className="rp-close" onClick={onClose} aria-label="Fermer">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>}
        </div>

        <div className="rp-header-actions">
          {canEdit ? <select className="dash-input rp-status-select" aria-label="Statut de l’inscription" disabled={changingStatus}
            value={item.status} onChange={e => updateStatus(e.target.value)}
            style={{ "--status-color": sc }}>
            <StatusOptions current={item.status} withIcons />
          </select> : <Badge label={STATUS_LABEL[item.status]} variant={STATUS_BADGE[item.status]} />}

          {canEdit && item.status !== "validated" && canTransition(item.status, "validated") && (
            <button type="button" className="rp-validate-btn" disabled={changingStatus} onClick={() => updateStatus("validated")}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Valider l’inscription
            </button>
          )}

          {trackActivity && openRequest && (() => {
            const followUp = requestFollowUp(item);
            const stage = REQUEST_STAGES[followUp.stage];
            return (
              <>
                <Badge label={stage.label} variant={stage.badge} />
                {followUp.cafToReview && <span className="res27-chip is-followup-due">Réponse CAF</span>}
                {followUp.followUpDue && <span className="res27-chip is-followup-due">Relance {followUpLabel(followUp.followUp)}</span>}
                {followUp.ownerName && <span className="res27-chip">Suivi par {followUp.ownerName}</span>}
              </>
            );
          })()}
          {sejourLink && (
            <a href={sejourLink} target="_blank" rel="noopener noreferrer" className="rp-icon-btn" title="Voir la réservation publique">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" stroke="currentColor">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
              </svg>
            </a>
          )}
        </div>

        <div className="rp-tabs">
          {tabs.map(t => (
            <button key={t.key} type="button"
              aria-pressed={activeTab === t.key} className={`rp-tab${activeTab === t.key ? " is-active" : ""}`}
              onClick={() => setPanelTab(t.key)}>{t.label}</button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="rp-body">
        {activeTab === "history" && <ReservationHistory item={item} openRequest={openRequest} onCrmChange={handleCrmChange} onGoToEmail={() => openEmail()} onComposeMessage={() => openEmail("custom")} onComposeWhatsApp={() => openEmail("custom", "whatsapp")} onFollowUp={() => openEmail("follow_up")} onGoToTarif={() => setPanelTab("tarif")} />}
        {activeTab === "tarif" && <PanelTarifTab item={item} onSave={handleSave} trackActivity={trackActivity} onGoToEmail={() => openEmail()} />}
        {activeTab === "info"  && <PanelInfoTab item={item} />}
        {activeTab === "convoyage" && <ConvoyageInfoTab item={item} />}
        {activeTab === "docs"  && <DocumentsTab item={item} onSave={handleSave} />}
        {activeTab === "email" && <MessageComposer key={quoteEmailVersion(item.raw)} item={item} initialTemplate={emailTemplate} initialChannel={messageChannel} onGoToTarif={() => setPanelTab("tarif")} onSent={trackActivity ? () => setPanelTab("history") : undefined} />}
        {activeTab === "edit"  && <EditTab item={item} onSave={handleSave} trackActivity={trackActivity} checkCapacity={checkCapacity} />}
        {activeTab === "notes" && <NotesTab item={item} onSave={handleSaveNotes} saving={saving} />}
      </div>

      <div className="rp-footer">
        {canEdit && <button type="button" className="dash-btn dash-btn-danger" onClick={handleDelete} disabled={deleting || saving}>
          {deleting ? "Suppression…" : "Supprimer"}
        </button>}
        {item.dateUpdatedMs > 0 && item.dateUpdatedMs !== item.dateMs && (
          <span style={{ fontSize: 11, color: "var(--dash-muted)" }}>Modifié le {fmt(item.dateUpdatedMs)}</span>
        )}
      </div>
    </section>
  );
}

/* ── New reservation modal ─────────────────────────────────────────────── */

const EMPTY_FORM = {
  status: "pending",
  // legal
  firstName: "", lastName: "", email: "", phone: "", relation: "",
  address: "", city: "", postalCode: "", cafOrSecu: "", qf: "", message: "",
  // child 1
  childFirstName: "", childLastName: "", childBirthDate: "", childBirthPlace: "", childCity: "",
  // session (catalogue)
  sessionId: "", sejourAgeGroup: "",
  // transport
  departureCity: "", returnCity: "", transportFee: "",
  // payment
  paymentMethod: "chequeVirement", estimatedMin: "", estimatedMax: "",
  // notes
  notes: "",
};

function NewReservationModal({ onClose, onCreated, initialSessionId = "", occupancyFor }) {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM, sessionId: initialSessionId });
  const [step, setStep] = useState(1); // 1=Séjour, 2=Enfant, 3=Parent, 4=Transport+Paiement
  const catalog = useBookableSessions();
  const session = catalog.byId.get(form.sessionId) || null;
  const sejour = session ? catalog.sejours.find((entry) => entry.id === session.sejourId) : null;
  const fill = session && occupancyFor ? occupancyFor(session) : null;

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const save = async () => {
    if (!session) {
      showToast("Choisissez la session de la réservation", "warning"); setStep(1); return;
    }
    if (!form.lastName && !form.firstName) {
      showToast("Le nom du responsable légal est requis", "warning"); return;
    }
    if (form.status === "validated" && fill?.full && !window.confirm(
      `La session est complète (${fill.validated}/${fill.capacity}). Créer quand même une réservation validée ?`,
    )) return;
    setSaving(true);
    try {
      const ref = generateRef();
      const data = {
        numeroDeReservation: ref,
        status: form.status,
        season: session.season,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        notes: form.notes,
        legal: {
          firstName: form.firstName,
          lastName:  form.lastName,
          email:     form.email,
          phone:     form.phone,
          relation:  form.relation,
          address:   form.address,
          city:      form.city,
          postalCode: form.postalCode,
          cafOrSecu: form.cafOrSecu,
          qf:        form.qf ? Number(form.qf) : null,
          message:   form.message,
        },
        minor: {
          numberOfChildren: "1",
          children: [{
            firstName:  form.childFirstName,
            lastName:   form.childLastName,
            birthDate:  form.childBirthDate,
            birthPlace: form.childBirthPlace,
            city:       form.childCity,
          }],
        },
        sejour: {
          id:        session.sejourId,
          sessionId: session.id,
          name:      session.sejourName,
          startDate: session.startDate,
          endDate:   session.endDate,
          ageGroup:  form.sejourAgeGroup,
        },
        transport: {
          departureCity: form.departureCity,
          returnCity:    form.returnCity,
          fee: form.transportFee !== "" ? Number(form.transportFee) : null,
        },
        options: { paymentMethod: form.paymentMethod },
        payment: {
          paymentMethod:    form.paymentMethod,
          paymentStatus:    "not_paid",
          estimatedPriceMin: form.estimatedMin !== "" ? Number(form.estimatedMin) : null,
          estimatedPriceMax: form.estimatedMax !== "" ? Number(form.estimatedMax) : null,
        },
      };

      const docRef = await addDoc(collection(db, COLLECTIONS.RESERVATIONS), data);
      const syncedTransports = await syncReservationToMatchingTransports(docRef.id, data);
      showToast(`Réservation ${ref} créée${syncedTransports ? ` et ajoutée à ${syncedTransports} transport(s)` : ""} !`, "success");
      onCreated({ ...mapReservation({ id: docRef.id, data: () => data }), id: docRef.id, dateMs: Date.now() });
      onClose();
    } catch (err) {
      console.error(err);
      showToast("Erreur lors de la création", "error");
    } finally {
      setSaving(false);
    }
  };

  const STEPS = ["Séjour", "Enfant", "Parent", "Paiement"];

  const F = ({ label, k, type = "text", placeholder = "", required = false, span2 = false }) => (
    <label className={`rp-edit-field${span2 ? " rp-edit-span2" : ""}`}>
      <span>{label}{required && <span style={{ color: "var(--dash-accent)" }}> *</span>}</span>
      <input className="dash-input" type={type} value={form[k]}
        onChange={e => set(k, e.target.value)} placeholder={placeholder} />
    </label>
  );

  return (
    <div className="res-new-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="res-new-modal">
        {/* Header */}
        <div className="res-new-header">
          <div>
            <div className="res-new-title">Nouvelle réservation manuelle</div>
            <div className="res-new-sub">Création directe dans Firestore</div>
          </div>
          <button type="button" className="rp-close" onClick={onClose}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Step indicator */}
        <div className="res-new-steps">
          {STEPS.map((s, i) => (
            <button key={i} type="button"
              className={`res-new-step${step === i + 1 ? " is-active" : ""}${step > i + 1 ? " is-done" : ""}`}
              onClick={() => setStep(i + 1)}>
              <span className="res-new-step-num">{step > i + 1 ? "✓" : i + 1}</span>
              <span>{s}</span>
            </button>
          ))}
        </div>

        {/* Form body */}
        <div className="res-new-body">
          {step === 1 && (
            <div className="rp-edit-grid">
              <label className="rp-edit-field rp-edit-span2">
                <span>Session <span style={{ color: "var(--dash-accent)" }}>*</span></span>
                <SessionSelect
                  sessions={catalog.sessions}
                  value={form.sessionId}
                  onChange={(sessionId) => {
                    const next = catalog.byId.get(sessionId);
                    const nextSejour = next ? catalog.sejours.find((entry) => entry.id === next.sejourId) : null;
                    setForm((previous) => ({ ...previous, sessionId, sejourAgeGroup: nextSejour?.ageGroups?.[0] || "" }));
                  }}
                />
                {catalog.loading && <small className="res27-hint">Chargement du catalogue…</small>}
                {!catalog.loading && !catalog.sessions.length && (
                  <small className="res27-hint">Aucune session ouverte : ajoutez d'abord des dates dans Séjours.</small>
                )}
                {fill && (
                  <small className={`res27-hint${fill.full ? " is-full" : ""}`}>
                    {fill.capacity
                      ? `${fill.validated}/${fill.capacity} enfants validés${fill.full ? " — session complète, préférez la liste d'attente" : ""}`
                      : `${fill.validated} enfant(s) validé(s) · capacité non renseignée`}
                  </small>
                )}
              </label>
              {sejour?.ageGroups?.length > 0 ? (
                <label className="rp-edit-field">
                  <span>Tranche d'âge</span>
                  <select className="dash-input" value={form.sejourAgeGroup} onChange={e => set("sejourAgeGroup", e.target.value)}>
                    <option value="">—</option>
                    {sejour.ageGroups.map(ag => <option key={ag} value={ag}>{ag}</option>)}
                  </select>
                </label>
              ) : (
                <F label="Tranche d'âge" k="sejourAgeGroup" placeholder="ex : 12-17 ans" />
              )}
              <div className="rp-edit-field">
                <span>Statut initial</span>
                <select className="dash-input" value={form.status} onChange={e => set("status", e.target.value)}>
                  <option value="pending">{RESERVATION_STATUS_META.pending.label}</option>
                  <option value="validated">{RESERVATION_STATUS_META.validated.label}</option>
                  <option value="waitlist">{RESERVATION_STATUS_META.waitlist.label}</option>
                </select>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="rp-edit-grid">
              <F label="Prénom de l'enfant" k="childFirstName" required />
              <F label="Nom de l'enfant" k="childLastName" required />
              <F label="Date de naissance" k="childBirthDate" type="date" />
              <F label="Lieu de naissance" k="childBirthPlace" placeholder="Ville" />
              <F label="Ville de résidence" k="childCity" />
            </div>
          )}

          {step === 3 && (
            <div className="rp-edit-grid">
              <F label="Prénom" k="firstName" required />
              <F label="Nom" k="lastName" required />
              <F label="Email" k="email" type="email" />
              <F label="Téléphone" k="phone" />
              <div className="rp-edit-field">
                <span>Lien de parenté</span>
                <select className="dash-input" value={form.relation} onChange={e => set("relation", e.target.value)}>
                  <option value="">—</option>
                  <option value="père">Père</option>
                  <option value="mère">Mère</option>
                  <option value="tuteur">Tuteur / Tutrice</option>
                  <option value="autre">Autre</option>
                </select>
              </div>
              <F label="N° CAF / Sécu" k="cafOrSecu" />
              <F label="Quotient familial (€)" k="qf" type="number" />
              <F label="Adresse" k="address" span2 />
              <F label="Code postal" k="postalCode" />
              <F label="Ville" k="city" />
              <label className="rp-edit-field rp-edit-span2">
                <span>Message / observations</span>
                <textarea className="dash-input" rows={3} style={{ resize: "vertical" }}
                  value={form.message} onChange={e => set("message", e.target.value)} />
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="rp-edit-grid">
              <F label="Ville de départ" k="departureCity" placeholder="ex : Paris" />
              <F label="Ville de retour"  k="returnCity"    placeholder="ex : Paris" />
              <F label="Frais transport (€)" k="transportFee" type="number" />
              <div className="rp-edit-field">
                <span>Mode de paiement</span>
                <select className="dash-input" value={form.paymentMethod} onChange={e => set("paymentMethod", e.target.value)}>
                  <option value="chequeVirement">Chèque / Virement</option>
                  <option value="CB">Carte bancaire (CB)</option>
                </select>
              </div>
              <F label="Prix estimé min (€)" k="estimatedMin" type="number" placeholder="ex : 700" />
              <F label="Prix estimé max (€)" k="estimatedMax" type="number" placeholder="ex : 900" />
              <label className="rp-edit-field rp-edit-span2">
                <span>Notes internes</span>
                <textarea className="dash-input" rows={3} style={{ resize: "vertical" }}
                  value={form.notes} onChange={e => set("notes", e.target.value)}
                  placeholder="Observations, contexte de cette réservation manuelle…" />
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="res-new-footer">
          <button type="button" className="dash-btn" onClick={onClose} disabled={saving}>Annuler</button>
          <div style={{ display: "flex", gap: 8 }}>
            {step > 1 && (
              <button type="button" className="dash-btn" onClick={() => setStep(s => s - 1)} disabled={saving}>
                ← Précédent
              </button>
            )}
            {step < 4 ? (
              <button type="button" className="dash-btn dash-btn-primary" onClick={() => setStep(s => s + 1)}>
                Suivant →
              </button>
            ) : (
              <button type="button" className="dash-btn dash-btn-primary" onClick={save} disabled={saving}>
                {saving ? "Création…" : "Créer la réservation"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Season / session views ─────────────────────────────────────────────── */

const VIEWS = [
  { key: "sessions",  label: "Sessions" },
  { key: "pending",   label: "Demandes à traiter" },
  { key: "validated", label: "Validées" },
  { key: "waitlist",  label: "Liste d'attente" },
  { key: "all",       label: "Toutes" },
  { key: "cancelled", label: "Annulées", muted: true },
];

const NO_SESSION = "__none__";

/* Colonnes des listes de suivi (demandes, liste d'attente) ; les colonnes CRM n'apparaissent que là. */
// Calculé une fois par version des données : une réservation modifiée reçoit un nouvel objet `raw`.
const moneyCache = new WeakMap();
function moneyOf(row) {
  const raw = row.raw || {};
  if (!moneyCache.has(raw)) moneyCache.set(raw, reservationMoney(raw));
  return moneyCache.get(raw);
}

function MoneyCell({ value, estimate, strong }) {
  return (
    <span className={`res-money${strong ? " is-strong" : ""}${estimate ? " is-estimate" : ""}`}
      title={estimate ? "Estimation : le devis n’est pas encore fait" : undefined}>
      {estimate && value > 0 ? "≈ " : ""}{fmtCur(value)}
    </span>
  );
}

// Deux lectures des mêmes dossiers : l'argent par réservation (production, admin), ou les enfants,
// une ligne chacun et sans aucun montant (direction, équipe).
const TABLE_VIEWS = {
  finance: { label: "Vue finances", columns: ["numeroDeReservation", "nom", "sessionLabel", "stayPrice", "transportPrice", "finalPrice", "aids", "familyShare", "alreadyPaid", "remainingValue", "status"] },
  families: { label: "Vue enfants", perChild: true, columns: ["childLastName", "childFirstName", "childAge", "sessionLabel", "departureCity", "legalGuardian", "numeroDeReservation", "status"] },
};

/** "2014-03-09" (formulaire) ou "09/03/2014" (saisie libre) → Date, sinon null. */
function parseBirthDate(value) {
  const text = String(value || "").trim();
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (match) return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  return null;
}

/** Âge en années pleines au `reference` (début du séjour), ou null si la date de naissance manque. */
function ageAt(birthDate, reference) {
  const birth = parseBirthDate(birthDate);
  if (!birth) return null;
  const on = parseBirthDate(reference) || new Date();
  let age = on.getFullYear() - birth.getFullYear();
  if (on.getMonth() < birth.getMonth() || (on.getMonth() === birth.getMonth() && on.getDate() < birth.getDate())) age -= 1;
  return age >= 0 && age < 30 ? age : null;
}

/** Une ligne par enfant du dossier ; `reservation` garde le dossier complet pour l'ouvrir au clic. */
function childRowsOf(item) {
  const raw = item.raw || {};
  const children = item.children?.length ? item.children : [raw.child || raw.participant || {}];
  return children.map((child, index) => {
    const lastName = child.lastName || child.nom || "";
    const firstName = child.firstName || child.prenom || (lastName ? "" : child.name || (item.childName !== "—" ? item.childName : ""));
    const birthDate = child.birthDate || child.dateNaissance || "";
    return {
      ...item,
      id: `${item.id}#${index}`,
      reservation: item,
      childLastName: lastName,
      childFirstName: firstName,
      childBirthDate: birthDate,
      childAge: ageAt(birthDate, item.sessionStartDate || item.sejourStartDate),
    };
  });
}
const TABLE_VIEW_STORAGE_KEY = "colocrew.reservations.tableView";

function MoneyTotals({ rows }) {
  const totals = useMemo(() => {
    const sum = { stay: 0, transport: 0, total: 0, aids: 0, family: 0, paid: 0, remaining: 0, estimates: 0, notValidated: 0 };
    rows.forEach((row) => {
      // Une demande ne compte dans le chiffre d'affaires qu'une fois validée.
      if (row.status !== "validated") { sum.notValidated += 1; return; }
      const money = moneyOf(row);
      if (!money.priced) { sum.estimates += 1; return; }
      sum.stay += money.stay; sum.transport += money.transport; sum.total += money.total;
      sum.aids += money.aids; sum.family += money.family.amount; sum.paid += money.paid; sum.remaining += money.remaining;
    });
    return sum;
  }, [rows]);
  const items = [
    ["Séjour", totals.stay], ["Transport", totals.transport], ["Total", totals.total],
    ["Aides", totals.aids], ["Familles", totals.family], ["Payé", totals.paid], ["Reste à payer", totals.remaining],
  ];
  return (
    <div className="res-money-totals" aria-label="Totaux des dossiers validés affichés">
      {items.map(([label, value]) => (
        <div key={label} className="res-money-total"><span>{label}</span><strong>{fmtCur(Math.round(value * 100) / 100)}</strong></div>
      ))}
      {(totals.estimates > 0 || totals.notValidated > 0) && (
        <p className="res-money-totals-note">
          {[
            totals.notValidated > 0 && `${totals.notValidated} dossier${totals.notValidated > 1 ? "s" : ""} non validé${totals.notValidated > 1 ? "s" : ""}`,
            totals.estimates > 0 && `${totals.estimates} dossier${totals.estimates > 1 ? "s" : ""} validé${totals.estimates > 1 ? "s" : ""} sans devis`,
          ].filter(Boolean).join(" et ")} : non compté{totals.notValidated + totals.estimates > 1 ? "s" : ""}.
        </p>
      )}
    </div>
  );
}

const CRM_COLUMNS = ["crmStage", "crmLastContact", "crmNextAction", "crmOwner"];
const FOLLOW_UP_COLUMNS = ["numeroDeReservation", "nom", "sessionLabel", ...CRM_COLUMNS, "finalPrice"];

function transportFilterValue(item) {
  return item.departureCity ? "__transport__" : "__sur_place__";
}

/** Attaches a mapped reservation to its catalog session (week, label, séjour id). */
function withSession(item, sessions, byId) {
  const sessionId = reservationSessionId(item.raw, sessions) || item.sessionId;
  const session = byId.get(sessionId) || null;
  return {
    ...item,
    sessionId: session ? session.id : (sessionId || ""),
    sejourId: session?.sejourId || item.sejourId,
    week: session?.week || item.week || "",
    sessionLabel: session ? sessionOptionLabel(session) : "",
    sessionDates: session ? formatDateRange(session.startDate, session.endDate) : formatDateRange(item.sejourStartDate, item.sejourEndDate),
    sessionStartDate: session?.startDate || item.sejourStartDate || "",
    inCatalog: Boolean(session),
  };
}

function SessionsOverview({ rows, orphan, onOpen, onCreate }) {
  if (!rows.length && !orphan) {
    return (
      <div className="dash-section" style={{ padding: 24 }}>
        <p className="dash-muted">Aucune session pour cette saison. Les sessions se créent dans les dates de chaque séjour.</p>
      </div>
    );
  }
  return (
    <section className="dash-section res27-sessions">
      <div className="hr-table-scroll">
        <table className="res27-session-table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Validés / capacité</th>
              <th>Demandes</th>
              <th>Liste d'attente</th>
              <th title="Réservations validées seulement">CA validé</th>
              <th>Encaissé</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ session, occupancy, fill }) => (
              <tr key={session.id} className={fill.full ? "is-full" : ""}>
                <td>
                  <button type="button" className="res27-session-link" onClick={() => onOpen(session.id)}>
                    <strong>{session.sejourName}</strong>
                    <span>{session.week} · {formatDateRange(session.startDate, session.endDate)}</span>
                  </button>
                  {!session.bookingOpen && <span className="res27-chip is-closed">Réservations fermées</span>}
                  {session.availabilityStatus === "full" && <span className="res27-chip is-closed">Marquée complète</span>}
                </td>
                <td>
                  <div className="res27-fill">
                    <span className="res27-fill-count">
                      {occupancy.validated}{fill.capacity ? ` / ${fill.capacity}` : ""}
                    </span>
                    {fill.capacity ? (
                      <span className="res27-fill-bar" aria-hidden="true">
                        <span style={{ width: `${fill.rate}%` }} className={fill.full ? "is-full" : fill.rate >= 80 ? "is-high" : ""} />
                      </span>
                    ) : <small className="res27-hint">capacité non renseignée</small>}
                    {fill.full && <span className="res27-chip is-full">Complet</span>}
                  </div>
                </td>
                <td>{occupancy.pending || "—"}</td>
                <td>{occupancy.waitlist || "—"}</td>
                <td>{occupancy.revenueValidated ? fmtCur(Math.round(occupancy.revenueValidated)) : "—"}</td>
                <td>{occupancy.collected ? fmtCur(Math.round(occupancy.collected)) : "—"}</td>
                <td className="res27-session-actions">
                  <button type="button" className="dash-btn" onClick={() => onOpen(session.id)}>
                    Réservations ({occupancy.files})
                  </button>
                  <button type="button" className="dash-btn" onClick={() => onCreate(session.id)} title="Nouvelle réservation sur cette session">+</button>
                </td>
              </tr>
            ))}
            {orphan && (
              <tr className="is-orphan">
                <td>
                  <button type="button" className="res27-session-link" onClick={() => onOpen(NO_SESSION)}>
                    <strong>Hors catalogue</strong>
                    <span>Réservations dont la session n'existe plus dans les séjours</span>
                  </button>
                </td>
                <td>{orphan.validated}</td>
                <td>{orphan.pending || "—"}</td>
                <td>{orphan.waitlist || "—"}</td>
                <td>{orphan.revenueValidated ? fmtCur(Math.round(orphan.revenueValidated)) : "—"}</td>
                <td>{orphan.collected ? fmtCur(Math.round(orphan.collected)) : "—"}</td>
                <td className="res27-session-actions">
                  <button type="button" className="dash-btn" onClick={() => onOpen(NO_SESSION)}>Réservations ({orphan.files})</button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ── Main export ────────────────────────────────────────────────────────── */

export default function Reservations() {
  const [items, setItems]               = useState([]);
  const [convoys, setConvoys]           = useState([]);
  const [view, setView]                 = useState("pending");
  const [filters, setFilters]           = useState({ sejour: "all", session: "all", transport: "all" });
  const [selectedItem, setSelectedItem] = useState(null);
  const [loading, setLoading]           = useState(true);
  const [newSessionId, setNewSessionId] = useState(null); // null = modal closed
  const [pickedSeason, setPickedSeason] = useState("");
  // Les réservations s'ouvrent sur l'argent ; le choix de vue est mémorisé.
  const tableViewKey = TABLE_VIEW_STORAGE_KEY;
  const [tableView, setTableView] = useState("finance");
  useEffect(() => {
    const stored = window.localStorage.getItem(tableViewKey);
    if (Object.hasOwn(TABLE_VIEWS, stored || "")) setTableView(stored);
  }, [tableViewKey]);
  const chooseTableView = (next) => {
    setTableView(next);
    try { window.localStorage.setItem(tableViewKey, next); } catch { /* navigation privée */ }
  };
  const { showToast } = useToast();
  const { currentUser } = useAuth();
  const { activeSeason, archivedSeasons, seasons } = useSeasons();
  const season = (pickedSeason && !archivedSeasons.has(pickedSeason) ? pickedSeason : activeSeason);
  const catalog = useSessionCatalog(season);

  const load = async () => {
    setLoading(true);
    try {
      const [snap, transportsSnap] = await Promise.all([
        getDocs(collection(db, COLLECTIONS.RESERVATIONS)),
        getDocs(collection(db, COLLECTIONS.TRANSPORTS)).catch(() => null),
      ]);
      setItems(snap.docs.map(mapReservation));
      setConvoys(transportsSnap ? transportsSnap.docs.map((entry) => ({ id: entry.id, ...entry.data() })) : []);
    } catch { showToast("Erreur de chargement", "error"); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    let active = true;
    getDocs(collection(db, COLLECTIONS.TRANSPORTS)).then((snapshot) => {
      if (active) setConvoys(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
    }).catch(() => {});
    const stop = onSnapshot(collection(db, COLLECTIONS.RESERVATIONS), (snapshot) => {
      setItems(snapshot.docs.map(mapReservation));
      setLoading(false);
    }, () => { setLoading(false); showToast("Erreur de chargement", "error"); });
    return () => { active = false; stop(); };
  }, []);

  /* Saisons ouvertes : celles des réservations et des documents `seasons`, sans les archivées. */
  const seasonOptions = useMemo(() => {
    const keys = new Set([activeSeason]);
    items.forEach((item) => item.season && keys.add(item.season));
    seasons.forEach((entry) => keys.add(entry.id));
    return [...keys].filter((key) => key && !archivedSeasons.has(key)).sort((a, b) => b.localeCompare(a));
  }, [items, seasons, activeSeason, archivedSeasons]);

  /* Réservations de la saison choisie, archivées exclues, rattachées à leur session, avec leur
     suivi CRM (étape, relance, priorité) calculé une fois pour toutes les listes. */
  const seasonItems = useMemo(() => {
    const now = new Date();
    return items
      .filter((item) => !isArchivedRecord(item.raw || item, archivedSeasons))
      .filter((item) => item.season === season || (!item.season && season === activeSeason))
      .map((item) => {
        const followUp = requestFollowUp(item, now);
        return { ...withSession(item, catalog.sessions, catalog.byId), followUp, priority: requestPriority(followUp) };
      });
  }, [items, archivedSeasons, season, activeSeason, catalog.sessions, catalog.byId]);

  const occupancy = useMemo(
    () => computeSessionOccupancy(seasonItems.map((item) => ({ ...item.raw, status: item.status, sejour: { ...(item.raw?.sejour || {}), sessionId: item.sessionId } })), catalog.sessions),
    [seasonItems, catalog.sessions],
  );

  const sessionRows = useMemo(() => catalog.sessions
    .filter((session) => filters.sejour === "all" || session.sejourId === filters.sejour)
    .map((session) => {
      const entry = occupancy.get(session.id) || { validated: 0, pending: 0, waitlist: 0, files: 0, revenueValidated: 0, collected: 0 };
      return { session, occupancy: entry, fill: sessionFillState(session.capacity, entry) };
    }), [catalog.sessions, occupancy, filters.sejour]);

  const orphanOccupancy = useMemo(() => {
    const orphans = seasonItems.filter((item) => !item.inCatalog);
    if (!orphans.length) return null;
    return computeSessionOccupancy(orphans.map((item) => ({ ...item.raw, status: item.status, sejour: { sessionId: NO_SESSION } }))).get(NO_SESSION);
  }, [seasonItems]);

  const fillFor = useCallback((sessionLike) => {
    const session = catalog.byId.get(sessionLike?.id || sessionLike?.sessionId);
    if (!session) return null;
    return sessionFillState(session.capacity, occupancy.get(session.id));
  }, [catalog.byId, occupancy]);

  /* Convois (aller / retour) de chaque réservation, en lecture seule. */
  const convoysByReservation = useMemo(() => {
    const map = new Map();
    convoys.forEach((transport) => (transport.passengers || []).forEach((passenger) => {
      if (!passenger.reservationId) return;
      if (!map.has(passenger.reservationId)) map.set(passenger.reservationId, {});
      map.get(passenger.reservationId)[transport.direction === "retour" ? "retour" : "aller"] = transport;
    }));
    return map;
  }, [convoys]);

  const sejourOptions = useMemo(() => {
    const map = new Map();
    catalog.sessions.forEach((session) => map.set(session.sejourId, session.sejourName));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "fr"));
  }, [catalog.sessions]);

  const sessionOptions = useMemo(
    () => catalog.sessions.filter((session) => filters.sejour === "all" || session.sejourId === filters.sejour),
    [catalog.sessions, filters.sejour],
  );

  /* Filtres séjour → session → transport, communs à toutes les listes. */
  const scopedItems = useMemo(() => seasonItems.filter((item) => {
    if (filters.session === NO_SESSION) return !item.inCatalog;
    if (filters.session !== "all" && item.sessionId !== filters.session) return false;
    if (filters.sejour !== "all" && item.sejourId !== filters.sejour) return false;
    if (filters.transport !== "all" && transportFilterValue(item) !== filters.transport) return false;
    return true;
  }), [seasonItems, filters]);

  const buckets = useMemo(() => {
    const result = { pending: [], validated: [], waitlist: [], cancelled: [] };
    scopedItems.forEach((item) => (result[item.status] || result.pending).push(item));
    return result;
  }, [scopedItems]);

  const childCounts = useMemo(() => {
    const count = (list) => list.reduce((total, item) => total + reservationChildCount(item), 0);
    return {
      all: count(scopedItems.filter((item) => item.status !== "cancelled")),
      pending: count(buckets.pending),
      validated: count(buckets.validated),
      waitlist: count(buckets.waitlist),
      cancelled: count(buckets.cancelled),
    };
  }, [scopedItems, buckets]);

  /* Pipeline des demandes : étape, relances échues, dossiers sans nouvelles, mes dossiers. */
  const [crmFilter, setCrmFilter] = useState("all");
  const isFollowUpView = view === "pending" || view === "waitlist";
  const crmFilters = useMemo(() => {
    const list = buckets[view === "waitlist" ? "waitlist" : "pending"] || [];
    const test = {
      all: () => true,
      due: (item) => item.followUp.followUpDue,
      stale: (item) => item.followUp.stale,
      mine: (item) => Boolean(currentUser) && item.followUp.ownerUid === currentUser.uid,
      unassigned: (item) => !item.followUp.ownerUid,
      ...Object.fromEntries(REQUEST_STAGE_ORDER.map((stage) => [stage, (item) => item.followUp.stage === stage])),
    };
    const entries = [
      { key: "all", label: "Toutes" },
      { key: "due", label: "À relancer", tone: "alert" },
      ...(view === "pending" ? REQUEST_STAGE_ORDER.filter((stage) => stage !== "waitlist").map((stage) => ({
        key: stage, label: REQUEST_STAGES[stage].label, tone: stage === "paid" ? "success" : "",
      })) : []),
      { key: "stale", label: "Sans nouvelles", tone: "warning", title: "Aucun échange depuis 7 jours et aucune relance prévue" },
      { key: "mine", label: "Mes dossiers" },
      { key: "unassigned", label: "Sans responsable" },
    ];
    return entries.map((entry) => ({ ...entry, items: list.filter(test[entry.key]) }));
  }, [buckets, view, currentUser]);

  const viewItems = useMemo(() => {
    if (view === "all") return scopedItems;
    if (isFollowUpView) return (crmFilters.find((entry) => entry.key === crmFilter) || crmFilters[0]).items;
    return buckets[view] || [];
  }, [view, scopedItems, buckets, isFollowUpView, crmFilters, crmFilter]);

  const setFilter = (key, value) => {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
      // Changer de séjour réinitialise la session choisie.
      ...(key === "sejour" ? { session: "all" } : {}),
    }));
    setSelectedItem(null);
  };

  const changeSeason = (value) => {
    setPickedSeason(value);
    setFilters({ sejour: "all", session: "all", transport: "all" });
    setSelectedItem(null);
  };

  const changeView = (next) => {
    setView(next);
    setSelectedItem(null);
    setCrmFilter("all");
  };

  const openSession = (sessionId) => {
    const session = catalog.byId.get(sessionId);
    setFilters((previous) => ({ ...previous, sejour: session ? session.sejourId : "all", session: sessionId }));
    setView("all");
    setSelectedItem(null);
  };

  const handleSave = (updated) => {
    setItems(prev => prev.map(x => x.id === updated.id ? { ...x, ...updated } : x));
    if (selectedItem?.id === updated.id) setSelectedItem(prev => ({ ...prev, ...updated }));
  };

  // Le statut change aussi `raw.status`, utilisé pour l'occupation des sessions.
  const handleStatusChange = (updated) => {
    const patch = { ...updated, raw: { ...(updated.raw || {}), status: updated.status } };
    setItems(prev => prev.map(x => x.id === updated.id ? { ...x, ...patch } : x));
    // La fiche reste ouverte après validation : la suite du dossier se gère au même endroit.
    if (selectedItem?.id === updated.id) {
      setSelectedItem(prev => ({ ...prev, ...patch }));
    }
  };

  const handleDelete = useCallback(async (id) => {
    try {
      await deleteDoc(doc(db, COLLECTIONS.RESERVATIONS, id));
      setItems(prev => prev.filter(x => x.id !== id));
      if (selectedItem?.id === id) setSelectedItem(null);
      showToast("Réservation supprimée", "success");
    } catch (err) {
      console.error(err);
      showToast("Impossible de supprimer", "error");
      throw err;
    }
  }, [showToast, selectedItem]);

  const handleCreated = (newItem) => {
    setItems(prev => [newItem, ...prev]);
    if (newItem.season && newItem.season !== season) setPickedSeason(newItem.season);
    setSelectedItem(withSession(newItem, catalog.sessions, catalog.byId));
  };

  const seasonTotals = useMemo(() => {
    let revenueValidated = 0;
    let collected = 0;
    occupancy.forEach((entry) => {
      revenueValidated += entry.revenueValidated;
      collected += entry.collected;
    });
    return { revenueValidated, collected };
  }, [occupancy]);

  const selectedSessionState = selectedItem ? fillFor(selectedItem) : null;

  const columns = useMemo(() => [
    {
      key: "numeroDeReservation",
      label: "Réservation",
      sortValue: row => row.dateMs || 0,
      render: row => (
        <div>
          <div style={{ fontWeight: 700, fontSize: 12 }}>{row.numeroDeReservation || "Sans référence"}</div>
          <div style={{ fontSize: 10.5, color: "var(--dash-muted)", marginTop: 1 }}>{fmt(row.dateMs)}</div>
        </div>
      ),
    },
    {
      key: "nom",
      label: "Nom",
      sortValue: row => row.nom || "",
      render: row => (
        <div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{row.nom}</div>
          {row.childName && row.childName !== "—" && (
            <div style={{ fontSize: 11, color: "var(--dash-muted)", marginTop: 1 }}>
              {row.children?.length > 1 ? `${row.children.length} enfants` : row.childName !== row.nom ? row.childName : null}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "childLastName",
      label: "Nom",
      sortValue: row => `${row.childLastName || "~"} ${row.childFirstName || ""}`.toLowerCase(),
      render: row => <strong style={{ fontSize: 13 }}>{row.childLastName || "—"}</strong>,
    },
    {
      key: "childFirstName",
      label: "Prénom",
      sortValue: row => (row.childFirstName || "~").toLowerCase(),
      render: row => <span style={{ fontSize: 13 }}>{row.childFirstName || "—"}</span>,
    },
    {
      key: "childAge",
      label: "Âge",
      sortValue: row => row.childAge ?? 99,
      render: row => (
        <div title="Âge au début du séjour">
          <div style={{ fontWeight: 600, fontSize: 13 }}>{row.childAge !== null ? `${row.childAge} ans` : "—"}</div>
          {row.childBirthDate && <div style={{ fontSize: 10.5, color: "var(--dash-muted)" }}>{fmtDate(row.childBirthDate) || row.childBirthDate}</div>}
        </div>
      ),
    },
    {
      key: "legalGuardian",
      label: "Responsable légal",
      sortValue: row => row.nom || "",
      render: row => (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{row.nom}</div>
          {row.phone && row.phone !== "—" && <div style={{ fontSize: 11, color: "var(--dash-muted)" }}>{row.phone}</div>}
          {row.email && row.email !== "—" && <div style={{ fontSize: 11, color: "var(--dash-muted)" }}>{row.email}</div>}
        </div>
      ),
    },
    {
      key: "email",
      label: "Contact",
      sortValue: row => row.email || "",
      render: row => (
        <div>
          <div style={{ fontSize: 12 }}>{row.email}</div>
          {row.phone && row.phone !== "—" && <div style={{ fontSize: 11, color: "var(--dash-muted)" }}>{row.phone}</div>}
        </div>
      ),
    },
    {
      key: "sessionLabel",
      label: "Session",
      sortValue: row => `${row.sejourStartDate || "9999"}|${row.sejourName}`,
      render: row => (
        <div className="res-week-cell">
          <strong>{row.week || "?"}</strong>
          <span>{row.sejourName !== "—" ? row.sejourName : ""}{row.sessionDates ? ` · ${row.sessionDates}` : ""}</span>
          {!row.inCatalog && <span className="res27-chip is-closed">Hors catalogue</span>}
        </div>
      ),
    },
    {
      key: "departureCity",
      label: "Transport",
      sortValue: row => row.departureCity || "",
      render: row => {
        const assigned = convoysByReservation.get(row.id) || {};
        return row.departureCity ? (
          <div style={{ fontSize: 12, display: "flex", gap: 4, flexWrap: "wrap" }}>
            <span style={{ background: "#f0fdf4", color: "#16a34a", borderRadius: 5, padding: "1px 7px", fontWeight: 600 }}>↑ {row.departureCity}</span>
            {row.returnCity && <span style={{ background: "#fff7f0", color: "#c2410c", borderRadius: 5, padding: "1px 7px", fontWeight: 600 }}>↓ {row.returnCity}</span>}
            {(assigned.aller || assigned.retour) && (
              <span className="res27-chip is-convoy" title="Inscrit sur un convoi (voir l'onglet Convoyage)">
                Convoi {assigned.aller ? "aller" : ""}{assigned.aller && assigned.retour ? " + " : ""}{assigned.retour ? "retour" : ""}
              </span>
            )}
          </div>
        ) : <span style={{ color: "var(--dash-muted)", fontSize: 12 }}>Sur place</span>;
      },
    },
    {
      key: "stayPrice",
      label: "Prix séjour",
      sortValue: row => moneyOf(row).stay,
      render: row => <MoneyCell value={moneyOf(row).stay} estimate={!moneyOf(row).priced} />,
    },
    {
      key: "transportPrice",
      label: "Prix transport",
      sortValue: row => moneyOf(row).transport,
      render: row => <MoneyCell value={moneyOf(row).transport} estimate={!moneyOf(row).priced} />,
    },
    {
      key: "finalPrice",
      label: "Prix total",
      sortValue: row => moneyOf(row).total,
      render: row => <MoneyCell value={moneyOf(row).total} estimate={!moneyOf(row).priced} strong />,
    },
    {
      key: "aids",
      label: "Aides",
      sortValue: row => moneyOf(row).aids,
      render: row => {
        const aids = moneyOf(row).funders.filter((funder) => funder.kind !== FAMILY_FUNDER);
        if (!aids.length) return <span className="res-money-muted">—</span>;
        return (
          <div className="res-money-cell" title={aids.map((funder) => `${funder.label} : ${fmtCur(funder.amount)}`).join("\n")}>
            <strong>{fmtCur(moneyOf(row).aids)}</strong>
            <span>{aids.map((funder) => funder.label).join(" · ")}</span>
          </div>
        );
      },
    },
    {
      key: "familyShare",
      label: "Part famille",
      sortValue: row => moneyOf(row).family.amount,
      render: row => <MoneyCell value={moneyOf(row).family.amount} estimate={!moneyOf(row).priced} />,
    },
    {
      key: "alreadyPaid",
      label: "Payé",
      sortValue: row => moneyOf(row).paid,
      render: row => (
        <span className={`res-money-paid${moneyOf(row).paid > 0 ? " is-positive" : ""}`}>{fmtCur(moneyOf(row).paid)}</span>
      ),
    },
    {
      key: "remainingValue",
      label: "Reste à payer",
      sortValue: row => moneyOf(row).remaining,
      render: row => {
        const money = moneyOf(row);
        const fromAids = Math.round((money.remaining - money.family.remaining) * 100) / 100;
        return (
          <div className="res-money-cell">
            <strong className={money.remaining > 0 ? "is-due" : "is-done"}>{fmtCur(money.remaining)}</strong>
            {fromAids > 0 && <span>dont aides {fmtCur(fromAids)}</span>}
          </div>
        );
      },
    },
    {
      key: "crmStage",
      label: "Étape",
      sortValue: row => REQUEST_STAGE_ORDER.indexOf(row.followUp?.stage),
      render: row => {
        const stage = REQUEST_STAGES[row.followUp?.stage];
        return stage ? <Badge label={stage.label} variant={stage.badge} /> : null;
      },
    },
    {
      key: "crmLastContact",
      label: "Dernier contact",
      sortValue: row => row.followUp?.lastContactMs || 0,
      render: row => {
        const followUp = row.followUp || {};
        if (!followUp.lastContactMs) {
          return <span className={`res-crm-muted${followUp.stale ? " is-warning" : ""}`}>Aucun · reçue {relativeDays(followUp.ageDays)}</span>;
        }
        return <span className={followUp.stale ? "res-crm-warning" : ""}>{relativeDays(followUp.daysSilent)}</span>;
      },
    },
    {
      key: "crmNextAction",
      label: "Prochaine action",
      sortValue: row => row.priority || "9",
      render: row => {
        const followUp = row.followUp || {};
        if (followUp.followUp) {
          return (
            <div className={`res-crm-next${followUp.followUpLate ? " is-late" : followUp.followUpDue ? " is-due" : ""}`}>
              <strong>Relance {followUpLabel(followUp.followUp)}</strong>
              {followUp.followUpNote && <span>{followUp.followUpNote}</span>}
            </div>
          );
        }
        if (followUp.stage === "paid") return <span className="res-crm-next is-paid"><strong>Valider l’inscription</strong></span>;
        if (followUp.cafToReview) return <span className="res-crm-next is-due"><strong>Réponse CAF à vérifier</strong></span>;
        if (followUp.stage === "to_send") return <span className="res-crm-next is-due"><strong>Vérifier ou envoyer le devis</strong></span>;
        if (followUp.stage === "new") return <span className="res-crm-next is-due"><strong>Premier contact</strong></span>;
        if (followUp.stale) return <span className="res-crm-warning">Sans nouvelles · à relancer</span>;
        return <span className="res-crm-muted">—</span>;
      },
    },
    {
      key: "crmOwner",
      label: "Suivi par",
      sortValue: row => row.followUp?.ownerName || "~",
      render: row => <span className={row.followUp?.ownerName ? "" : "res-crm-muted"}>{row.followUp?.ownerName ? row.followUp.ownerName.split("@")[0] : "—"}</span>,
    },
    {
      key: "dateMs",
      label: "Date inscription",
      sortValue: row => row.dateMs || 0,
      render: row => <span style={{ fontSize: 12, color: "var(--dash-muted)" }}>{fmt(row.dateMs)}</span>,
    },
    {
      key: "status",
      label: "Statut",
      sortable: false,
      render: row => (
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
          <Badge label={STATUS_LABEL[row.status] || row.status} variant={STATUS_BADGE[row.status] || "neutral"} />
          {row.status === "pending" && row.followUp && <Badge label={REQUEST_STAGES[row.followUp.stage].label} variant={REQUEST_STAGES[row.followUp.stage].badge} />}
          {row.depositPaid && <span className="res27-chip is-deposit">Acompte</span>}
        </div>
      ),
    },
  ], [convoysByReservation]);

  const emptyLabels = {
    all: "Aucune réservation pour ces filtres.",
    pending: "Aucune demande en attente.",
    validated: "Aucune inscription validée pour ces filtres.",
    waitlist: "Personne en liste d'attente.",
    cancelled: "Aucune réservation annulée.",
  };
  const filteredSession = catalog.byId.get(filters.session);
  const perChild = !isFollowUpView && TABLE_VIEWS[tableView].perChild;
  const tableRows = useMemo(() => (perChild ? viewItems.flatMap(childRowsOf) : viewItems), [perChild, viewItems]);

  // Rendue dans <body> : sinon la modale reste prise sous l'en-tête du site (z-index de la mise en page).
  const reservationModal = selectedItem && typeof document !== "undefined" && createPortal(
    <div className="res-crm-overlay" onClick={(event) => event.target === event.currentTarget && setSelectedItem(null)}>
      <div className="res-crm-modal" role="dialog" aria-modal="true" aria-label={"Réservation " + (selectedItem.nom || "")}>
        <ReservationPanel key={selectedItem.id}
          modal item={selectedItem}
          initialTab="history"
          occupancyFor={fillFor} sessionState={selectedSessionState}
          onClose={() => setSelectedItem(null)} onSave={handleSave}
          onDelete={handleDelete} onStatusChange={handleStatusChange}
        />
      </div>
    </div>,
    document.body,
  );

  return (
    <>
      {reservationModal}
      <div className="res-page-layout">
        <div className="res-main">
          <div className="dash-page">
            <header className="dash-page-header dash-page-header-row">
              <div>
                <h1>Réservations</h1>
                <p>Saison {season} · séjour → session → réservations. Les saisons clôturées se consultent dans les archives.</p>
              </div>
              <div className="dash-row-actions" style={{ flexWrap: "wrap" }}>
                <label className="res27-season-picker">
                  <span>Saison</span>
                  <select className="dash-input" value={season} onChange={(event) => changeSeason(event.target.value)}>
                    {seasonOptions.map((key) => (
                      <option key={key} value={key}>{key}{key === activeSeason ? " (active)" : ""}</option>
                    ))}
                  </select>
                </label>
                <div className="res-stat-badge res-stat-green">
                  <span className="res-stat-value">{childCounts.validated}</span>
                  <span className="res-stat-label">enfants validés</span>
                </div>
                <div className="res-stat-badge res-stat-orange">
                  <span className="res-stat-value">{childCounts.pending}</span>
                  <span className="res-stat-label">enfants en attente</span>
                </div>
                {childCounts.waitlist > 0 && (
                  <div className="res-stat-badge res27-stat-indigo">
                    <span className="res-stat-value">{childCounts.waitlist}</span>
                    <span className="res-stat-label">liste d'attente</span>
                  </div>
                )}
                {seasonTotals.revenueValidated > 0 && (
                  <div className="res-stat-badge res-stat-pink">
                    <span className="res-stat-value" style={{ fontSize: 13 }}>{fmtCur(Math.round(seasonTotals.revenueValidated))}</span>
                    <span className="res-stat-label">CA validé</span>
                  </div>
                )}
                <button type="button" className="dash-btn" onClick={load}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
                    <polyline points="23 4 23 10 17 10" /><path d="M20.5 15A9 9 0 1 1 21 9" />
                  </svg>
                  Actualiser
                </button>
                <button type="button" className="dash-btn" disabled={!items.length}
                  title="Un parent par ligne, toutes saisons : téléphones, emails, enfants, séjours"
                  onClick={() => showToast(downloadParentsCsv(items.map((entry) => entry.raw || {})) + " parents exportés", "success")}>
                  Exporter les parents (CSV)
                </button>
                <button type="button" className="dash-btn dash-btn-primary" onClick={() => setNewSessionId(filteredSession?.id || "")}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  Nouvelle réservation
                </button>
              </div>
            </header>

            {/* Sélecteur de vue */}
            <div className="res-view-selector">
              {VIEWS.map((entry) => (
                <button key={entry.key} type="button"
                  className={`res-view-btn${entry.muted ? " res-view-btn-muted" : ""}${view === entry.key ? " is-active" : ""}`}
                  onClick={() => changeView(entry.key)}>
                  {entry.label}
                  <span className="res-view-count">
                    {entry.key === "sessions" ? sessionRows.length : childCounts[entry.key]}
                  </span>
                </button>
              ))}
            </div>

            {/* Filtres séjour → session → transport */}
            <div className="res27-filters">
              <select className="dash-input" value={filters.sejour} onChange={(event) => setFilter("sejour", event.target.value)}>
                <option value="all">Tous les séjours</option>
                {sejourOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              {view !== "sessions" && (
                <>
                  <select className="dash-input" value={filters.session} onChange={(event) => setFilter("session", event.target.value)}>
                    <option value="all">Toutes les sessions</option>
                    {sessionOptions.map((session) => (
                      <option key={session.id} value={session.id}>
                        {filters.sejour === "all" ? `${session.sejourCode} ` : ""}{session.week} · {formatDateRange(session.startDate, session.endDate)}
                      </option>
                    ))}
                    {orphanOccupancy && <option value={NO_SESSION}>Hors catalogue</option>}
                  </select>
                  <select className="dash-input" value={filters.transport} onChange={(event) => setFilter("transport", event.target.value)}>
                    <option value="all">Tous les transports</option>
                    <option value="__transport__">Avec transport</option>
                    <option value="__sur_place__">Sur place</option>
                  </select>
                </>
              )}
              {(filters.sejour !== "all" || filters.session !== "all" || filters.transport !== "all") && (
                <button type="button" className="dash-btn" onClick={() => setFilters({ sejour: "all", session: "all", transport: "all" })}>
                  Réinitialiser
                </button>
              )}
            </div>

            {view !== "sessions" && filteredSession && (() => {
              const fill = fillFor(filteredSession);
              return (
                <div className="res27-session-banner">
                  <strong>{sessionOptionLabel(filteredSession)}</strong>
                  <span>
                    {fill.validated}{fill.capacity ? ` / ${fill.capacity}` : ""} enfants validés
                    {fill.remaining !== null ? ` · ${fill.remaining} place(s) restante(s)` : ""}
                  </span>
                  {fill.full && <span className="res27-chip is-full">Complet — nouvelles demandes en liste d'attente</span>}
                </div>
              );
            })()}

            {/* Pipeline des demandes : étapes, relances et responsables */}
            {isFollowUpView && (
              <div className="res-crm-pipeline" role="group" aria-label="Filtrer les demandes">
                {crmFilters.map((entry) => (
                  <button key={entry.key} type="button" title={entry.title}
                    aria-pressed={crmFilter === entry.key}
                    className={`res-crm-chip${entry.tone ? ` is-${entry.tone}` : ""}${crmFilter === entry.key ? " is-active" : ""}`}
                    onClick={() => setCrmFilter(entry.key)}>
                    {entry.label}
                    <span className="res-view-count">{entry.items.length}</span>
                  </button>
                ))}
              </div>
            )}

            {loading || catalog.loading ? (
              <div className="dash-section" style={{ padding: 24 }}>
                <p className="dash-muted">Chargement…</p>
              </div>
            ) : view === "sessions" ? (
              <SessionsOverview
                rows={sessionRows}
                orphan={filters.sejour === "all" ? orphanOccupancy : null}
                onOpen={openSession}
                onCreate={(sessionId) => setNewSessionId(sessionId)}
              />
            ) : (
              <>
              {!isFollowUpView && (
                <div className="res-table-views">
                  <div className="dash-subtabs" role="group" aria-label="Colonnes affichées">
                    {Object.entries(TABLE_VIEWS).map(([key, entry]) => (
                      <button key={key} type="button" aria-pressed={tableView === key}
                        className={`dash-subtab${tableView === key ? " is-active" : ""}`} onClick={() => chooseTableView(key)}>
                        {entry.label}
                      </button>
                    ))}
                  </div>
                  {tableView === "finance" && <MoneyTotals rows={viewItems} />}
                </div>
              )}
              <DataTable
                key={isFollowUpView ? "follow-up" : "files-" + tableView}
                columns={isFollowUpView
                  ? columns.filter((column) => FOLLOW_UP_COLUMNS.includes(column.key))
                  : TABLE_VIEWS[tableView].columns.map((key) => columns.find((column) => column.key === key)).filter(Boolean)}
                data={tableRows}
                searchableKeys={["nom","email","childName","childFirstName","childLastName","sejourName","departureCity","returnCity","numeroDeReservation","week"]}
                defaultSortKey={isFollowUpView ? "crmNextAction" : perChild ? "childLastName" : "numeroDeReservation"}
                defaultSortDirection={isFollowUpView || perChild ? "asc" : "desc"}
                onRowClick={(row) => setSelectedItem(row.reservation || row)}
                emptyLabel={isFollowUpView && crmFilter !== "all" ? "Aucune demande pour ce filtre." : emptyLabels[view] || "Aucune réservation."}
                toolsInline
              />
              </>
            )}
          </div>
        </div>

      </div>

      {newSessionId !== null && (
        <NewReservationModal
          initialSessionId={newSessionId}
          occupancyFor={fillFor}
          onClose={() => setNewSessionId(null)}
          onCreated={handleCreated}
        />
      )}
    </>
  );
}
