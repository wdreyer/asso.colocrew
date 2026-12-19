"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useStaffAuth } from "@/src/contexts/StaffAuthContext";
import { personName } from "./format";
import EspaceTopBar from "./EspaceTopBar";
import { effectiveDashboardSections } from "@/src/lib/dashboardAccess";

/** Navigation of the team space: its own top bar, tabs on desktop, a bottom bar on phones. */

const BASE = "/espace-equipe";

export const ICONS = {
  home: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  calendar: "M7 3v3m10-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  bus: "M5 16V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10M5 16h14M5 16v3m14-3v3M8 12h.01M16 12h.01M5 9h14",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6",
  check: "M9 12l2 2 4-4M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
  history: "M12 8v4l3 2M3.05 11a9 9 0 1 1 .5 4M3 4v5h5",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3",
  wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zm13 7h.01",
};

export const TABS = [
  { href: BASE, label: "Accueil", icon: ICONS.home, exact: true },
  { href: `${BASE}/planning`, label: "Mes séjours", icon: ICONS.calendar },
  { href: `${BASE}/convoyages`, label: "Convoyages", icon: ICONS.bus },
  { href: `${BASE}/frais`, label: "Frais", icon: ICONS.receipt },
  { href: `${BASE}/documents`, label: "Documents", icon: ICONS.file },
  { href: `${BASE}/contrats`, label: "Contrats", icon: ICONS.check },
  { href: `${BASE}/historique`, label: "Historique", icon: ICONS.history },
  { href: `${BASE}/profil`, label: "Profil", icon: ICONS.person },
];

function isActive(pathname, tab) {
  return tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
}

function Icon({ path, className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/**
 * `preview` ({ label, backHref, homeHref, tabs }) : aperçu « vue direction » ouvert depuis le dashboard.
 * Ses onglets sont ceux de la session (déroulé, enfants, budget, transport), tous cliquables.
 */
export default function EspaceShell({ children, preview = null }) {
  const pathname = usePathname() || BASE;
  const { member, account, signOut } = useStaffAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const hasDashboard = effectiveDashboardSections(account).length > 0;
  const name = personName(member) || personName(account);
  const tabs = preview ? preview.tabs : TABS;
  // Sur téléphone : quatre onglets et « Plus » pour le reste (l'aperçu en a quatre, sans « Plus »).
  const mobileMain = preview ? tabs : tabs.slice(0, 4);
  const mobileMore = preview ? [] : tabs.slice(4);
  const moreActive = mobileMore.some((tab) => isActive(pathname, tab));

  return (
    <div className="min-h-screen bg-[#f8f2fb] text-[#24173D]">
      {preview ? (
        <EspaceTopBar homeHref={preview.homeHref} title="Vue direction"
          badge={<span className="hidden rounded-full bg-[#B8336A] px-2.5 py-1 text-xs font-bold sm:inline">Aperçu</span>}>
          <Link className="font-bold text-[#efbfd7] hover:text-white" href={preview.backHref}>Retour au dashboard</Link>
        </EspaceTopBar>
      ) : (
        <EspaceTopBar>
          <span className="hidden max-w-48 truncate text-[#e9daee] md:inline">{name}</span>
          {hasDashboard && <Link className="font-bold text-[#efbfd7] hover:text-white" href="/dashboard">Dashboard</Link>}
          <button type="button" onClick={signOut} className="hidden font-bold text-[#efbfd7] hover:text-white sm:block">Se déconnecter</button>
        </EspaceTopBar>
      )}

      <div className="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:pb-16 sm:pt-6">
        {preview && (
          <div className="mb-5 rounded-2xl border border-[#f1c2d6] bg-[#fff0f6] px-4 py-3 text-sm text-[#5b4d6b]">
            <p className="font-bold text-[#B8336A]">Aperçu de la vue direction{preview.label && <span className="font-normal text-[#5b4d6b]"> · {preview.label}</span>}</p>
            <p className="mt-0.5">Ce que voit la direction de cette session dans son espace équipe. Rien n’est enregistré depuis l’aperçu.</p>
          </div>
        )}

        <nav className="mb-6 hidden gap-1 overflow-x-auto rounded-2xl border border-[#ece3f3] bg-white p-1.5 sm:flex" aria-label={preview ? "Rubriques de la session" : "Espace équipe"}>
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive(pathname, tab) ? "page" : undefined}
              className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-bold transition ${isActive(pathname, tab) ? "bg-[#B8336A] text-white" : "text-[#5b4d6b] hover:bg-[#f8f2fb]"}`}
            >
              {preview && <Icon path={tab.icon} className="h-4 w-4" />}
              {tab.label}
            </Link>
          ))}
        </nav>

        {children}
      </div>

      {moreOpen && (
        <div className="fixed inset-0 z-40 bg-[#24173D]/30 sm:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-x-3 bottom-[84px] rounded-2xl bg-white p-2 shadow-xl" onClick={(event) => event.stopPropagation()}>
            {mobileMore.map((tab) => (
              <Link key={tab.href} href={tab.href} onClick={() => setMoreOpen(false)} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-base font-bold ${isActive(pathname, tab) ? "bg-[#fff0f6] text-[#B8336A]" : "text-[#24173D]"}`}>
                <Icon path={tab.icon} /> {tab.label}
              </Link>
            ))}
            <button type="button" onClick={() => { setMoreOpen(false); signOut(); }} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-base font-bold text-[#b42318]">
              <Icon path="M15 17l5-5-5-5M20 12H9M12 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h7" /> Se déconnecter
            </button>
          </div>
        </div>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-[#ece3f3] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden" aria-label={preview ? "Rubriques de la session" : "Espace équipe"}>
        <div className={`grid ${mobileMore.length ? "grid-cols-5" : "grid-cols-4"}`}>
          {mobileMain.map((tab) => (
            <Link key={tab.href} href={tab.href} className={`flex flex-col items-center gap-0.5 py-2.5 text-[0.68rem] font-bold ${isActive(pathname, tab) ? "text-[#B8336A]" : "text-[#7b6c8b]"}`}>
              <Icon path={tab.icon} className="h-6 w-6" />
              {tab.label}
            </Link>
          ))}
          {mobileMore.length > 0 && (
            <button type="button" onClick={() => setMoreOpen((open) => !open)} className={`flex flex-col items-center gap-0.5 py-2.5 text-[0.68rem] font-bold ${moreActive || moreOpen ? "text-[#B8336A]" : "text-[#7b6c8b]"}`}>
              <Icon path="M5 12h.01M12 12h.01M19 12h.01" className="h-6 w-6" />
              Plus
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}
