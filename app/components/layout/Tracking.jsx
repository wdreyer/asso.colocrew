"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  CONSENT_EVENT, GTM_CONTAINER_ID, clearTrackerCookies, consentModeState, isTrackedPath, readConsent, trackEvent,
} from "@/src/lib/consent";

/**
 * Seul point de chargement des traceurs du site. Le consentement par défaut (tout refusé) est posé
 * avant, dans le <head> (CONSENT_DEFAULT_SCRIPT). Le conteneur Google Ads (Ad Grants) ne se charge
 * qu'avec l'accord « Publicité », jamais sur le dashboard, l'espace équipe ni les dossiers famille.
 */

function loadContainer() {
  if (document.getElementById("gtm-container")) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const script = document.createElement("script");
  script.id = "gtm-container";
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtm.js?id=" + GTM_CONTAINER_ID;
  document.head.appendChild(script);
}

function linkEvent(href) {
  if (/^tel:/i.test(href)) return "clic_telephone";
  if (/^https?:\/\/(wa\.me|api\.whatsapp\.com|(www\.)?whatsapp\.com\/send)/i.test(href)) return "clic_whatsapp";
  return "";
}

export default function Tracking() {
  const pathname = usePathname() || "/";
  const tracked = isTrackedPath(pathname);
  const [consent, setConsent] = useState(undefined);

  useEffect(() => {
    setConsent(readConsent());
    const onChange = (event) => setConsent(event.detail);
    window.addEventListener(CONSENT_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_EVENT, onChange);
  }, []);

  useEffect(() => {
    if (consent === undefined) return;
    if (!tracked) {
      // Arrivée sur un espace privé depuis le site avec le conteneur déjà chargé : on le décharge.
      if (window.google_tag_manager?.[GTM_CONTAINER_ID]) window.location.reload();
      return;
    }
    if (!consent?.ads) {
      // Cookies laissés par les anciens traceurs (chargés sans accord jusqu'ici) ou après un retrait.
      clearTrackerCookies();
      return;
    }
    window.dataLayer = window.dataLayer || [];
    // eslint-disable-next-line prefer-rest-params
    (function gtag() { window.dataLayer.push(arguments); })("consent", "update", consentModeState(consent));
    loadContainer();
  }, [tracked, consent]);

  // Clics sur un numéro de téléphone ou WhatsApp, où qu'ils soient sur le site (texte des fiches compris).
  useEffect(() => {
    if (!tracked) return undefined;
    const onClick = (event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      const name = link ? linkEvent(link.getAttribute("href") || "") : "";
      if (name) trackEvent(name);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [tracked]);

  return null;
}
