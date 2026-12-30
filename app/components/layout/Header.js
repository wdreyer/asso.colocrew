"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// useLayoutEffect côté navigateur seulement (pas d'avertissement au rendu serveur).
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
import Image from "next/image";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  FaBars,
  FaChevronDown,
  FaComments,
  FaEnvelope,
  FaPhone,
  FaTimes,
  FaArrowRight,
} from "react-icons/fa";
import { auth, db } from "@/src/lib/firebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import WhatsAppLink, { WHATSAPP_NUMBER } from "./WhatsAppLink";
import { trackEvent } from "@/src/lib/consent";
import { formatAgesLabel, formatSessionsLabel, usePublicSejours } from "@/src/lib/usePublicSejours";
import { formatHolidayZones, sessionsHolidayZones } from "@/src/lib/schoolHolidays";
import { PROMO_CAMPAIGN, findPromoCode, promoCampaignActive } from "@/src/lib/promoCodes";
import { sejourPath } from "@/src/lib/sejourUrls";
import { OPEN_OFFER_EVENT } from "./ChristmasOffer";

/* ─── DATA ─────────────────────────────────── */

/** Menu entries for every séjour still to come (see usePublicSejours). */
function useSejoursItems() {
  return (usePublicSejours() || []).map((sejour) => ({
    href: sejourPath(sejour),
    label: sejour.name || sejour.id,
    sub: [formatAgesLabel(sejour.ageGroups), formatSessionsLabel(sejour.dates), formatHolidayZones(sessionsHolidayZones(sejour.dates))].filter(Boolean).join(" · "),
    image: sejour.heroImage || sejour.image || "/load.png",
  }));
}

const infosItems = [
  { href: "/aide-financement", label: "Aides et financements" },
  { href: "/faq", label: "FAQ" },
];

const aproposItems = [
  { href: "/qui-sommes-nous", label: "L'association" },
  { href: "/anims", label: "Équipe et recrutement" },
  { href: "/merch", label: "Boutique" },
  { href: "/soutenir", label: "Nous soutenir" },
];

/* ─── CSS INJECTÉ ────────────────────────────── */
const injectCss = `
  /* ── Hover effets ── */
  .hdr-sejour-card:hover { background: #fdf6f9 !important; }
  .hdr-sejour-card:hover .hdr-card-img { transform: scale(1.06) !important; }
  .hdr-sejour-card:hover .hdr-card-title { color: #B8336A !important; }
  .hdr-sejour-card:hover .hdr-card-cta { letter-spacing: 0.06em !important; gap: 8px !important; }
  .hdr-simple-item:hover { background: #fdf3f7 !important; color: #B8336A !important; }
  .hdr-simple-item:hover .hdr-arrow { color: #B8336A !important; transform: translateX(4px) !important; }
  .hdr-nav-btn:hover { color: #B8336A !important; }
  .hdr-nav-btn:hover .hdr-nav-chevron { color: #B8336A !important; }
  .hdr-blog-link:hover { color: #B8336A !important; }

  /* ── Barre principale (hauteur + padding responsive) ── */
  .hdr-main-bar {
    height: 80px;
    position: relative;
    max-width: 1280px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 0 24px;
  }
  @media (max-width: 1023px) { .hdr-main-bar { height: 72px; padding: 0 16px; } }
  @media (max-width: 719px)  { .hdr-main-bar { height: 64px; padding: 0 12px; } }

  /* ── Logo ── */
  .hdr-logo-img { height: 54px; width: auto; }
  .hdr-logo-name {
    margin: 0; font-family: var(--font-baloo), cursive; font-weight: 800;
    color: #2a2050; line-height: 1; font-size: 36px;
  }
  .hdr-logo-sub {
    margin: 4px 0 0; font-weight: 700; color: #B8336A;
    letter-spacing: 0.25em; font-size: 13px;
  }
  @media (max-width: 1023px) {
    .hdr-logo-img  { height: 46px; }
    .hdr-logo-name { font-size: 30px; }
    .hdr-logo-sub  { font-size: 11px; letter-spacing: 0.18em; margin-top: 2px; }
  }
  @media (max-width: 719px) {
    .hdr-logo-img  { height: 38px; }
    .hdr-logo-name { font-size: 26px; }
    .hdr-logo-sub  { font-size: 10px; letter-spacing: 0.12em; }
  }

  /* ── Boutons de nav (réduction padding puis police) ── */
  .hdr-nav-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    background: none;
    border: none;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.18s;
    padding: 9px 12px;
  }
  .hdr-blog-link {
    display: inline-flex;
    align-items: center;
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #24173d;
    text-decoration: none;
    white-space: nowrap;
    transition: color 0.18s;
    padding: 9px 12px;
  }
  /* Étape 1 : réduire le padding */
  @media (max-width: 1279px) {
    .hdr-nav-btn   { padding: 8px 9px; }
    .hdr-blog-link { padding: 8px 9px; }
  }
  @media (max-width: 1023px) {
    .hdr-nav-btn   { padding: 7px 6px; }
    .hdr-blog-link { padding: 7px 6px; }
  }
  @media (max-width: 860px) {
    .hdr-nav-btn   { padding: 6px 5px; }
    .hdr-blog-link { padding: 6px 5px; }
  }
  @media (max-width: 750px) {
    .hdr-nav-btn   { padding: 5px 4px; }
    .hdr-blog-link { padding: 5px 4px; }
  }
  /* Étape 2 : réduire la police */
  @media (max-width: 1023px) {
    .hdr-nav-btn   { font-size: 0.9rem; letter-spacing: 0.03em; }
    .hdr-blog-link { font-size: 0.9rem; letter-spacing: 0.03em; }
  }
  @media (max-width: 860px) {
    .hdr-nav-btn   { font-size: 0.82rem; letter-spacing: 0.02em; }
    .hdr-blog-link { font-size: 0.82rem; letter-spacing: 0.02em; }
  }
  @media (max-width: 750px) {
    .hdr-nav-btn   { font-size: 0.76rem; letter-spacing: 0; }
    .hdr-blog-link { font-size: 0.76rem; letter-spacing: 0; }
  }

  /* ── Padding interne de la nav (côté droit : 0 pour que les CTAs soient collés au bord) ── */
  .hdr-nav-inner { padding-left: 24px; padding-right: 0; }
  @media (max-width: 1023px) { .hdr-nav-inner { padding-left: 12px; } }
  @media (max-width: 860px)  { .hdr-nav-inner { padding-left: 6px;  } }
  @media (max-width: 750px)  { .hdr-nav-inner { padding-left: 2px;  } }

  /* ── MES RÉSERVATIONS ── */
  .hdr-top-link {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 0.88rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    color: #2b2250;
    text-decoration: none;
    text-transform: uppercase;
    white-space: nowrap;
    transition: color 0.18s ease, transform 0.18s ease;
  }
  .hdr-top-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #B8336A;
    opacity: 0.68;
    flex-shrink: 0;
    transition: opacity 0.18s ease, transform 0.18s ease;
  }
  .hdr-top-link:hover { color: #B8336A !important; transform: translateY(-1px); }
  .hdr-top-link:hover .hdr-top-dot { opacity: 1; transform: scale(1.2); }
  @media (max-width: 1279px) { .hdr-top-link { font-size: 0.82rem; letter-spacing: 0.05em; gap: 6px; } }
  @media (max-width: 1180px) { .hdr-top-link { display: none; } }
  @media (max-width: 1023px) { .hdr-top-link { font-size: 0.76rem; letter-spacing: 0.03em; gap: 5px; } }
  /* Masqué seulement sur les petits écrans (après réduction max) */
  @media (max-width: 859px)  { .hdr-top-link { display: none; } }

  /* ── Pill RÉSERVER ── */
  .hdr-resa-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.875rem;
    font-weight: 700;
    color: #B8336A;
    background: #fce8f0;
    border: 2px solid #B8336A;
    border-radius: 999px;
    padding: 8px 16px;
    text-decoration: none;
    white-space: nowrap;
    transition: background 0.2s, color 0.2s;
  }
  .hdr-resa-pill:hover { background: #B8336A !important; color: #fff !important; }
  @media (max-width: 1279px) { .hdr-resa-pill { padding: 7px 13px; font-size: 0.825rem; } }
  @media (max-width: 1023px) { .hdr-resa-pill { padding: 6px 10px; font-size: 0.78rem; gap: 4px; } }
  @media (max-width: 860px)  { .hdr-resa-pill { padding: 5px 9px;  font-size: 0.73rem; gap: 3px; } }
  @media (max-width: 750px)  { .hdr-resa-pill { padding: 4px 8px;  font-size: 0.68rem; } }

  /* ── Zone CTAs — enfant direct de hdr-main-bar, toujours collée à droite ── */
  .hdr-ctas {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
  }
  @media (max-width: 1279px) { .hdr-ctas { gap: 8px; } }
  @media (max-width: 1023px) { .hdr-ctas { gap: 6px; } }
  @media (max-width: 860px)  { .hdr-ctas { gap: 4px; } }

  /* ── Téléphone (toujours visible, taille réduite) ── */
  .hdr-phone-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    border-radius: 999px;
    border: 1px solid #eadfce;
    background: #fff;
    padding: 8px 12px;
    font-size: 0.875rem;
    font-weight: 600;
    color: #24173d;
    text-decoration: none;
    white-space: nowrap;
    transition: border-color 0.2s, color 0.2s;
  }
  .hdr-phone-link:hover { border-color: #B8336A !important; color: #B8336A !important; }
  @media (max-width: 1279px) { .hdr-phone-link { padding: 7px 10px; font-size: 0.82rem; } }
  @media (max-width: 1023px) { .hdr-phone-link { padding: 6px 8px;  font-size: 0.78rem; gap: 6px; } }
  @media (max-width: 860px)  { .hdr-phone-link { padding: 5px 7px;  font-size: 0.73rem; gap: 5px; } }
  @media (max-width: 750px)  { .hdr-phone-link { padding: 4px 6px;  font-size: 0.68rem; gap: 4px; } }

  .hdr-resa-cta-link {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 1.15rem;
    font-weight: 700;
    color: #B8336A;
    text-decoration: none;
    border-bottom: 2px solid transparent;
    padding-bottom: 2px;
    transition: border-color 0.22s, gap 0.22s, color 0.18s;
  }
  .hdr-resa-cta-link:hover {
    border-color: #B8336A !important;
    gap: 14px !important;
    color: #982a57 !important;
  }
`;

/* ─── SÉJOURS DROPDOWN ─────────────────────── */

function SejoursDropdown({ open }) {
  const sejoursItems = useSejoursItems();
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: "100%",
        paddingTop: 10,
        width: 560,
        zIndex: 60,
        opacity: open ? 1 : 0,
        pointerEvents: open ? "auto" : "none",
        transition: "opacity 0.2s ease, transform 0.2s ease",
        transform: open ? "translateY(0)" : "translateY(8px)",
      }}
    >
      <div style={{
        background: "#fff",
        border: "1px solid #e9ddd0",
        borderRadius: 14,
        boxShadow: "0 20px 60px rgba(33,21,55,0.18)",
        overflow: "hidden",
      }}>
        <div style={{ padding: "12px 20px 8px", borderBottom: "1px solid #f3eee8" }}>
          <p style={{ margin: 0, fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.14em", color: "#9e91b0", textTransform: "uppercase" }}>
            Nos prochains séjours
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
          {sejoursItems.map((s, i) => (
            <Link
              key={s.href}
              href={s.href}
              className="hdr-sejour-card"
              style={{
                display: "block",
                textDecoration: "none",
                borderRight: i % 2 === 0 ? "1px solid #f3eee8" : "none",
                transition: "background 0.18s",
              }}
            >
              <div style={{ position: "relative", height: 148, overflow: "hidden" }}>
                <Image
                  src={s.image}
                  alt={s.label}
                  fill
                  className="hdr-card-img"
                  style={{ objectFit: "cover", transition: "transform 0.55s ease" }}
                  sizes="280px"
                />
                <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.5) 100%)" }} />
              </div>

              <div style={{ padding: "14px 18px 16px" }}>
                <p className="hdr-card-title" style={{
                  margin: "0 0 4px",
                  fontFamily: 'var(--font-baloo), cursive',
                  fontWeight: 800, fontSize: "1rem",
                  color: "#1f1640", lineHeight: 1.25,
                  transition: "color 0.18s",
                }}>{s.label}</p>
                <p style={{ margin: "0 0 10px", fontSize: "0.76rem", color: "#7d748f", fontWeight: 500 }}>{s.sub}</p>
                <span className="hdr-card-cta" style={{
                  display: "inline-flex", alignItems: "center", gap: 5,
                  fontSize: "0.8rem", fontWeight: 700, color: "#B8336A",
                  transition: "gap 0.2s, letter-spacing 0.2s",
                }}>
                  Voir le séjour <FaArrowRight size={10} />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <div style={{ padding: "11px 20px", borderTop: "1px solid #f3eee8", background: "#fdf8fb" }}>
          <Link href="/sejours" style={{ fontSize: "0.82rem", fontWeight: 700, color: "#B8336A", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
            className="hover:opacity-75 transition-opacity">
            Voir tous les séjours <FaArrowRight size={10} />
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ─── DROPDOWN SIMPLE ──────────────────────── */

function SimpleDropdown({ items, open, width = 240 }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: "100%",
        paddingTop: 10,
        width,
        zIndex: 60,
        opacity: open ? 1 : 0,
        pointerEvents: open ? "auto" : "none",
        transition: "opacity 0.2s ease, transform 0.2s ease",
        transform: open ? "translateY(0)" : "translateY(8px)",
      }}
    >
      <div style={{
        background: "#fff",
        border: "1px solid #e9ddd0",
        borderRadius: 10,
        boxShadow: "0 16px 48px rgba(33,21,55,0.16)",
        overflow: "hidden",
        padding: "6px 0",
      }}>
        {items.map((item) => (
          <Link
            key={item.href + item.label}
            href={item.href}
            className="hdr-simple-item"
            style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "11px 18px",
              fontSize: "0.92rem", fontWeight: 600,
              color: "#2d2445", textDecoration: "none",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            {item.label}
            <FaArrowRight
              size={9}
              className="hdr-arrow"
              style={{ color: "#e0c8d8", flexShrink: 0, transition: "color 0.15s, transform 0.15s" }}
            />
          </Link>
        ))}
      </div>
    </div>
  );
}

/* ─── NAV ITEM avec dropdown ───────────────── */

function NavItem({ label, openKey, itemKey, setOpenKey, children }) {
  const isOpen = openKey === itemKey;

  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setOpenKey(itemKey)}
      onMouseLeave={() => setOpenKey("")}
    >
      <button
        type="button"
        className="hdr-nav-btn"
        onClick={() => setOpenKey(isOpen ? "" : itemKey)}
        style={{
          color: isOpen ? "#B8336A" : "#24173d",
          transition: "color 0.18s",
        }}
      >
        {label}
        <FaChevronDown
          className="hdr-nav-chevron"
          size={11}
          style={{
            transition: "transform 0.22s ease, color 0.18s",
            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
            color: isOpen ? "#B8336A" : "#b0a8c0",
          }}
        />
      </button>
      {children}
    </div>
  );
}

/* ─── MOBILE MENU ──────────────────────────── */

function MobileMenu({ isOpen, closeMenu }) {
  const [openSection, setOpenSection] = useState("sejours");
  const sejoursItems = useSejoursItems();
  if (!isOpen) return null;

  const sections = [
    { key: "sejours", label: "SÉJOURS", items: sejoursItems.map((s) => ({ href: s.href, label: s.label })) },
    { key: "infos", label: "INFOS PRATIQUES", items: infosItems },
    { key: "apropos", label: "COLOCREW", items: aproposItems },
  ];

  return (
    <div style={{ borderTop: "1px solid #eadfce", background: "#fff", padding: 16 }} className="md:hidden">
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {sections.map((s) => {
          const active = openSection === s.key;
          return (
            <div key={s.key} style={{ border: "1px solid #eadfce", borderRadius: 8, overflow: "hidden" }}>
              <button
                type="button"
                onClick={() => setOpenSection(active ? "" : s.key)}
                style={{
                  display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between",
                  padding: "13px 16px", fontSize: "0.9rem", fontWeight: 700, letterSpacing: "0.06em",
                  color: active ? "#B8336A" : "#24173d",
                  background: active ? "#fdf8fb" : "#fff",
                  border: "none", cursor: "pointer", transition: "background 0.15s, color 0.15s",
                }}
              >
                {s.label}
                <FaChevronDown size={11} style={{
                  transition: "transform 0.2s",
                  transform: active ? "rotate(180deg)" : "rotate(0)",
                  color: active ? "#B8336A" : "#b0a8c0",
                }} />
              </button>
              {active && (
                <div style={{ borderTop: "1px solid #f3eee8", background: "#fdf8fb", padding: "6px 0" }}>
                  {s.items.map((item) => (
                    <Link
                      key={item.href + item.label}
                      href={item.href}
                      onClick={closeMenu}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 18px", fontSize: "0.9rem", fontWeight: 600, color: "#362d4f", textDecoration: "none", transition: "color 0.15s" }}
                      className="hover:text-[#B8336A]"
                    >
                      <FaArrowRight size={9} style={{ color: "#d4b8ce", flexShrink: 0 }} />
                      {item.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        <Link href="/blog" onClick={closeMenu}
          style={{ display: "block", border: "1px solid #eadfce", borderRadius: 8, padding: "13px 16px", fontSize: "0.9rem", fontWeight: 700, letterSpacing: "0.06em", color: "#24173d", textDecoration: "none" }}
          className="hover:text-[#B8336A]">
          BLOG
        </Link>

        <Link
          href="/reserver"
          onClick={closeMenu}
          className="flex items-center justify-center gap-1.5 text-[#B8336A] bg-[#fce8f0] border-2 border-[#B8336A] font-bold text-sm px-4 py-3 rounded-full hover:bg-[#B8336A] hover:text-white transition-colors duration-200"
          style={{ textDecoration: "none" }}
        >
          RÉSERVER <span className="font-black">↗</span>
        </Link>
      </div>
    </div>
  );
}

/* ─── CONTACT WIDGET ───────────────────────── */

const INPUT_STYLE = {
  width: "100%", border: "1px solid #e4d8f0", borderRadius: 8,
  padding: "9px 12px", fontSize: "0.82rem", fontWeight: 500,
  color: "#24173d", outline: "none", background: "#fdfaff",
  boxSizing: "border-box",
};

function ContactWidget() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("form");
  const [form, setForm] = useState({ telephone: "", email: "", message: "" });
  const [status, setStatus] = useState("idle"); // "idle" | "sending" | "sent" | "error"

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.email || !form.message) return;
    setStatus("sending");
    try {
      const res = await fetch("/api/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formType: "contact",
          nom: "",
          prenom: "",
          email: form.email,
          telephone: form.telephone,
          message: form.message,
        }),
      });
      setStatus(res.ok ? "sent" : "error");
      if (res.ok) trackEvent("contact_envoye");
    } catch {
      setStatus("error");
    }
  };

  const reset = () => {
    setForm({ telephone: "", email: "", message: "" });
    setStatus("idle");
  };

  return (
    <div className="fixed bottom-[max(5rem,calc(var(--bottom-bar-height,0px)+0.75rem))] right-5 z-[65] md:bottom-[max(1.5rem,calc(var(--bottom-bar-height,0px)+0.75rem))]">
      {!open ? (
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => { setTab("form"); setOpen(true); }}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#a82d61] px-4 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#8f2451] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a82d61]"
            aria-label="Nous contacter"
          >
            <FaComments size={18} aria-hidden="true" /> Contact
          </button>
        </div>
      ) : (
        <div style={{ width: "min(320px, calc(100vw - 2.5rem))", maxHeight: "calc(100dvh - 7rem - var(--bottom-bar-height, 0px))", border: "1px solid #eadfce", background: "#fff", borderRadius: 14, overflowY: "auto", boxShadow: "0 20px 48px rgba(25,17,44,0.22)" }}>

          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "#21153c", padding: "12px 16px", color: "#fff" }}>
            <p style={{ margin: 0, fontSize: "0.78rem", fontWeight: 700, letterSpacing: "0.08em" }}>NOUS CONTACTER</p>
            <button type="button" aria-label="Fermer la fenêtre de contact" onClick={() => { setOpen(false); reset(); }} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}><FaTimes /></button>
          </div>

          {/* Onglets */}
          <div style={{ display: "flex", borderBottom: "1px solid #f0e8f5" }}>
            {[{ key: "form", label: "Message" }, { key: "coords", label: "Coordonnées" }].map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-pressed={tab === key}
                style={{
                  flex: 1, padding: "10px 0", fontSize: "0.78rem", fontWeight: 700,
                  border: "none", cursor: "pointer", background: tab === key ? "#fff" : "#fdf8fc",
                  color: tab === key ? "#B8336A" : "#9b8db0",
                  borderBottom: tab === key ? "2px solid #B8336A" : "2px solid transparent",
                  transition: "all 0.15s",
                }}
              >{label}</button>
            ))}
          </div>

          {/* Onglet formulaire */}
          {tab === "form" && (
            <div style={{ padding: 16 }}>
              {status === "sent" ? (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <p style={{ fontSize: "1.5rem", marginBottom: 8 }}>✅</p>
                  <p style={{ fontSize: "0.85rem", fontWeight: 700, color: "#1e1040", marginBottom: 4 }}>Message envoyé !</p>
                  <p style={{ fontSize: "0.75rem", color: "#7a6f90", marginBottom: 16 }}>On vous répondra par e-mail.</p>
                  <button type="button" onClick={reset} style={{ fontSize: "0.78rem", color: "#B8336A", fontWeight: 700, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}>Envoyer un autre message</button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <p style={{ margin: 0, fontSize: "0.8rem", color: "#645c79" }}>Laissez-nous un message. On vous répondra par e-mail.</p>
                  <div>
                    <label htmlFor="contact-widget-phone" style={{ fontSize: "0.72rem", fontWeight: 700, color: "#7a6f90", display: "block", marginBottom: 4 }}>Téléphone</label>
                    <input
                      id="contact-widget-phone"
                      autoComplete="tel"
                      type="tel"
                      placeholder="06 00 00 00 00"
                      value={form.telephone}
                      onChange={(e) => setForm((p) => ({ ...p, telephone: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-widget-email" style={{ fontSize: "0.72rem", fontWeight: 700, color: "#7a6f90", display: "block", marginBottom: 4 }}>Email *</label>
                    <input
                      id="contact-widget-email"
                      autoComplete="email"
                      type="email"
                      placeholder="vous@email.com"
                      required
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-widget-message" style={{ fontSize: "0.72rem", fontWeight: 700, color: "#7a6f90", display: "block", marginBottom: 4 }}>Message *</label>
                    <textarea
                      id="contact-widget-message"
                      placeholder="Votre question ou message…"
                      required
                      rows={4}
                      value={form.message}
                      onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
                      style={{ ...INPUT_STYLE, resize: "none", lineHeight: 1.5 }}
                    />
                  </div>
                  {status === "error" && (
                    <p role="alert" style={{ fontSize: "0.72rem", color: "#e11d48", margin: 0 }}>Une erreur est survenue. Réessayez.</p>
                  )}
                  <button
                    type="submit"
                    disabled={status === "sending"}
                    style={{ background: "#B8336A", color: "#fff", border: "none", borderRadius: 100, padding: "10px 0", fontSize: "0.82rem", fontWeight: 700, cursor: "pointer", transition: "background 0.18s", opacity: status === "sending" ? 0.7 : 1 }}
                  >
                    {status === "sending" ? "Envoi…" : "Envoyer"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Onglet coordonnées */}
          {tab === "coords" && (
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <a href="tel:0184210230" style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid #eadfce", borderRadius: 8, padding: "10px 14px", fontSize: "0.875rem", fontWeight: 600, color: "#24173d", textDecoration: "none", transition: "border-color 0.15s" }} className="hover:border-[#B8336A]">
                <FaPhone style={{ color: "#B8336A", flexShrink: 0 }} /> 01 84 21 02 30
              </a>
              <a href="mailto:info@colocrew.com" style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid #eadfce", borderRadius: 8, padding: "10px 14px", fontSize: "0.875rem", fontWeight: 600, color: "#24173d", textDecoration: "none", transition: "border-color 0.15s" }} className="hover:border-[#B8336A]">
                <FaEnvelope style={{ color: "#B8336A", flexShrink: 0 }} /> info@colocrew.com
              </a>
              <WhatsAppLink className="flex min-h-11 items-center gap-3 rounded-lg border border-[#c5e8d7] bg-[#f1fbf5] px-3.5 py-2 text-sm font-semibold text-[#07613c] transition-colors hover:bg-[#e2f6ea] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087548]">
                WhatsApp · {WHATSAPP_NUMBER}
              </WhatsAppLink>
              <p style={{ margin: 0, fontSize: "0.75rem", color: "#645c79" }}>On vous répond rapidement, en général sous 24h.</p>
            </div>
          )}

        </div>
      )}
    </div>
  );
}

/* ─── HEADER ───────────────────────────────── */

export default function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openKey, setOpenKey] = useState("");
  const [isAdminSession, setIsAdminSession] = useState(false);
  const campaign = promoCampaignActive() ? findPromoCode(PROMO_CAMPAIGN.code) : null;
  // Séjours concernés et dernier jour de l'offre, affichés dans le bandeau.
  const campaignSejours = campaign?.bannerSejours || [];
  const campaignEnd = campaign ? PROMO_CAMPAIGN.until.split("-").reverse().slice(0, 2).join("/") : "";
  const headerRef = useRef(null);

  // Hauteur réelle de l'en-tête (le bandeau passe sur 1 à 3 lignes selon l'écran) : le contenu commence dessous.
  useBrowserLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--header-height", `${Math.ceil(header.getBoundingClientRect().height)}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let mounted = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!mounted) return;

      if (!user?.uid) {
        setIsAdminSession(false);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, COLLECTIONS.ADMINS, user.uid));
        if (mounted) setIsAdminSession(adminSnap.exists());
      } catch {
        if (mounted) setIsAdminSession(false);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return (
    <>
      <style>{injectCss}</style>

      <header ref={headerRef} style={{ position: "fixed", inset: "0 0 auto 0", zIndex: 50, borderBottom: "1px solid #e9ddd0", background: "rgba(255,255,255,0.97)", backdropFilter: "blur(12px)" }}>

        {/* Bandeau */}
        <div style={{ background: "#B8336A" }}>
          <div className="relative mx-auto flex max-w-[1240px] items-center justify-center px-4 py-1 sm:h-8 sm:py-0">
            <div className="flex flex-col items-center gap-0.5 text-white sm:flex-row sm:gap-2" style={{ margin: 0, fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.14em", lineHeight: 1.2 }}>
              {campaign ? (
                <>
                  <span><span aria-hidden="true" className="mr-1.5 text-[#f3d27a]">✦</span>NOËL • −{campaign.value} % <span>SUR {campaignSejours.length ? campaignSejours.join(", ").toUpperCase() : (campaign.scope || "").toUpperCase()} </span>JUSQU&apos;AU {campaignEnd} • CODE {campaign.code}</span>
                  <span className="hidden opacity-70 sm:inline">|</span>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event(OPEN_OFFER_EVENT))}
                    className="font-bold uppercase underline underline-offset-2 transition-opacity hover:opacity-80"
                    style={{ letterSpacing: "inherit" }}
                  >
                    EN PROFITER
                  </button>
                </>
              ) : (
                <>
                  <span>SAISON 2027 • RÉSERVATIONS OUVERTES</span>
                  <span className="hidden opacity-70 sm:inline">|</span>
                  <Link
                    href="/sejours"
                    className="underline underline-offset-2 transition-opacity hover:opacity-80"
                  >
                    DÉCOUVRIR LES SÉJOURS 2027
                  </Link>
                </>
              )}
            </div>
            {isAdminSession ? (
              <Link
                href="/dashboard"
                className="absolute right-2 top-1/2 hidden -translate-y-1/2 items-center rounded-full border border-white/35 bg-white/15 px-2.5 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.08em] text-white transition hover:bg-white/25 sm:inline-flex"
              >
                Dashboard
              </Link>
            ) : null}
          </div>
        </div>

        {/* Barre principale */}
        <div className="hdr-main-bar">

          {/* Logo */}
          <Link href="/" style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
            <Image src="/LogoColoCrew.png" alt="Logo ColoCrew" width={74} height={74}
              className="hdr-logo-img" priority />
            <div className="hidden sm:block" style={{ lineHeight: 1 }}>
              <p className="hdr-logo-name">ColoCrew</p>
              <p className="hdr-logo-sub">SAISON 2027</p>
            </div>
          </Link>

          {/* Nav desktop — items seulement, visible à partir de md (768px) */}
          <nav className="hidden md:flex flex-1 items-center hdr-nav-inner" style={{ gap: 0, flexWrap: "nowrap" }}>

            <NavItem label="SÉJOURS" itemKey="sejours" openKey={openKey} setOpenKey={setOpenKey}>
              <SejoursDropdown open={openKey === "sejours"} />
            </NavItem>

            <NavItem label="INFOS PRATIQUES" itemKey="infos" openKey={openKey} setOpenKey={setOpenKey}>
              <SimpleDropdown items={infosItems} open={openKey === "infos"} width={260} />
            </NavItem>

            <NavItem label="COLOCREW" itemKey="apropos" openKey={openKey} setOpenKey={setOpenKey}>
              <SimpleDropdown items={aproposItems} open={openKey === "apropos"} width={220} />
            </NavItem>

            <Link href="/blog" className="hdr-blog-link">
              BLOG
            </Link>
          </nav>

          {/* CTAs — enfant direct de la barre → toujours collés au bord droit */}
          <div className="hidden md:flex hdr-ctas">

            {/* Téléphone */}
            <a href="tel:0184210230" className="hdr-phone-link">
              <FaPhone size={12} />
              01 84 21 02 30
            </a>

            {/* Réserver — pill rose */}
            <Link href="/reserver" className="hdr-resa-pill">
              RÉSERVER <span style={{ fontWeight: 900 }}>↗</span>
            </Link>

            {/* MES RÉSERVATIONS — dernier = collé au bord droit */}
            <Link href="/reservation" className="hdr-top-link">
              <span className="hdr-top-dot" />
              MES RÉSERVATIONS
            </Link>
          </div>

          {/* Burger — uniquement en dessous de md */}
          <button
            type="button"
            onClick={() => setMobileOpen((p) => !p)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#24173d", padding: 4 }}
            className="md:hidden"
          >
            {mobileOpen ? <FaTimes size={24} /> : <FaBars size={24} />}
          </button>
        </div>

        <MobileMenu isOpen={mobileOpen} closeMenu={() => setMobileOpen(false)} />
      </header>

      <ContactWidget />
    </>
  );
}

