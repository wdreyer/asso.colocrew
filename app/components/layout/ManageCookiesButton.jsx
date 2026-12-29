"use client";

import { openConsentManager } from "@/src/lib/consent";

/** « Gérer mes cookies » : rouvre le bandeau pour changer d'avis (accord ou retrait). */
export default function ManageCookiesButton({ className = "" }) {
  return <button type="button" onClick={openConsentManager} className={className}>Gérer mes cookies</button>;
}
