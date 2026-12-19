"use client";

import { usePathname } from "next/navigation";

/** Espaces à part, avec leur propre barre : ni menu ni pied de page du site public. */
const APP_PREFIXES = ["/espace-equipe"];

export function isAppSpace(pathname) {
  return APP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));
}

export default function SiteChrome({ header, footer, children }) {
  const pathname = usePathname() || "/";
  if (isAppSpace(pathname)) return children;
  return (
    <div className="flex flex-col min-h-screen">
      {header}
      <main className="pt-[100px] md:pt-[108px] lg:pt-[114px] flex-grow">{children}</main>
      {footer}
    </div>
  );
}
