"use client";

import { usePathname } from "next/navigation";
import { promoCampaignActive } from "@/src/lib/promoCodes";

/** Espaces à part, avec leur propre barre : ni menu ni pied de page du site public. */
const APP_PREFIXES = ["/espace-equipe"];

export function isAppSpace(pathname) {
  return APP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));
}

export default function SiteChrome({ header, footer, children }) {
  const pathname = usePathname() || "/";
  if (isAppSpace(pathname)) return children;
  // Le contenu commence sous l'en-tête fixe : sa hauteur mesurée (--header-height), ou une estimation avant
  // le chargement du script, plus haute pendant une offre (le bandeau prend une ligne de plus sur mobile).
  const padding = promoCampaignActive()
    ? "pt-[var(--header-height,114px)] md:pt-[var(--header-height,105px)] lg:pt-[var(--header-height,113px)]"
    : "pt-[var(--header-height,100px)] md:pt-[var(--header-height,108px)] lg:pt-[var(--header-height,114px)]";
  return (
    <div className="flex flex-col min-h-screen">
      {header}
      <main className={`${padding} flex-grow`}>{children}</main>
      {footer}
    </div>
  );
}
