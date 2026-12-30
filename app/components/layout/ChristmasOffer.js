"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FaArrowRight, FaCheck, FaRegCopy, FaTimes } from "react-icons/fa";
import { PROMO_CAMPAIGN, findPromoCode, promoCampaignActive, promoCampaignEndLabel, promoCoversSejour, rememberPromoCode } from "@/src/lib/promoCodes";
import { formatAgesLabel, formatSessionsLabel, usePublicSejours } from "@/src/lib/usePublicSejours";
import { sejourPath } from "@/src/lib/sejourUrls";

export const OPEN_OFFER_EVENT = "colocrew:open-offer";

/** Pages où l'offre n'a pas sa place : les espaces privés. */
const HIDDEN_PREFIXES = ["/dashboard", "/espace-equipe", "/login", "/admin"];
const SEEN_KEY = "colocrew-offre-" + PROMO_CAMPAIGN.code.toLowerCase();

// Flocons placés à la main : rien d'aléatoire, et peu nombreux.
const FLAKES = [
  [6, 0, 9, 3], [14, 2.5, 11, 2], [23, 5, 8, 4], [31, 1, 12, 2], [42, 3.5, 10, 3], [51, 6, 9, 2],
  [60, 0.5, 13, 3], [68, 4, 10, 2], [77, 2, 11, 4], [85, 5.5, 9, 2], [93, 1.5, 12, 3], [37, 7, 10, 2],
];

const css = `
  @keyframes cc-snow { from { transform: translate3d(0, -12px, 0); opacity: 0; } 12% { opacity: .9; } to { transform: translate3d(14px, 260px, 0); opacity: 0; } }
  @keyframes cc-offer-in { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
  @keyframes cc-fade { from { opacity: 0; } to { opacity: 1; } }
  .cc-flake { position: absolute; top: 0; border-radius: 9999px; background: #fff; animation: cc-snow linear infinite; }
  .cc-offer { animation: cc-offer-in .35s ease-out both; }
  .cc-backdrop { animation: cc-fade .25s ease-out both; }
  @media (prefers-reduced-motion: reduce) { .cc-flake, .cc-offer, .cc-backdrop { animation: none; } .cc-flake { opacity: .6; } }
`;

function startsWithAny(pathname, prefixes) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));
}

/**
 * Offre de Noël : s'ouvre une fois, à l'arrivée sur la page d'accueil, puis seulement depuis le bandeau. Le code choisi se reporte tout seul dans la réservation.
 */
export default function ChristmasOffer() {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef(null);
  const sejours = usePublicSejours();
  const promo = findPromoCode(PROMO_CAMPAIGN.code);
  const hidden = startsWithAny(pathname, HIDDEN_PREFIXES);

  const close = useCallback(() => {
    setOpen(false);
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* sans stockage, l'offre reviendra */ }
  }, []);

  useEffect(() => {
    if (hidden || !promoCampaignActive()) return undefined;
    const show = () => setOpen(true);
    window.addEventListener(OPEN_OFFER_EVENT, show);
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === "1"; } catch { seen = true; }
    const timer = !seen && pathname === "/" ? window.setTimeout(show, 1200) : null;
    return () => {
      window.removeEventListener(OPEN_OFFER_EVENT, show);
      if (timer) window.clearTimeout(timer);
    };
  }, [hidden, pathname]);

  // Une page quittée referme l'offre : elle a servi.
  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open, close]);

  if (hidden || !open || !promo) return null;

  const choose = () => {
    rememberPromoCode(promo.code);
    close();
  };
  const copy = async () => {
    rememberPromoCode(promo.code);
    try {
      await navigator.clipboard.writeText(promo.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  // Seuls les séjours concernés par le code (hiver 2027).
  const list = (sejours || []).filter((sejour) => promoCoversSejour(promo.code, sejour)).slice(0, 3);
  // Un seul séjour en ligne : l'offre mène droit à sa page, où se trouve la réservation.
  const featured = list.length === 1 ? list[0] : null;

  return (
    <div className="cc-backdrop fixed inset-0 z-[1000] flex items-end justify-center bg-[#1b1230]/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      onClick={(event) => event.target === event.currentTarget && close()}>
      <style>{css}</style>
      <div role="dialog" aria-modal="true" aria-labelledby="cc-offer-title"
        className="cc-offer relative grid max-h-[92vh] w-full max-w-[760px] overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:rounded-3xl">
        <button ref={closeRef} type="button" onClick={close} aria-label="Fermer l’offre"
          className="absolute right-3 top-3 z-10 grid size-9 place-items-center rounded-full bg-white/90 text-[#24173D] shadow-sm transition hover:text-[#B8336A]">
          <FaTimes aria-hidden="true" />
        </button>

        <div className="relative h-40 overflow-hidden sm:h-auto sm:min-h-[420px]">
          <Image src="/images/ski-hero-poster.jpg" alt="" fill sizes="(min-width: 640px) 340px, 100vw" className="object-cover object-[40%_50%]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#24173D]/85 via-[#24173D]/25 to-[#24173D]/10" />
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
            {FLAKES.map(([left, delay, duration, size], index) => (
              <span key={index} className="cc-flake" style={{ left: left + "%", width: size, height: size, animationDelay: delay + "s", animationDuration: duration + "s" }} />
            ))}
          </div>
          <div className="absolute inset-x-0 bottom-0 p-5 text-white">
            <p className="font-title text-5xl font-bold leading-none sm:text-6xl">−{promo.value}&nbsp;%</p>
            <p className="mt-1 text-sm font-semibold text-white/85">sur les {promo.scope || "séjours 2027"}</p>
          </div>
        </div>

        <div className="flex flex-col gap-4 p-5 sm:p-7">
          <div>
            <p className="flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-[0.16em] text-[#B8336A]">
              <span aria-hidden="true" className="text-[#d4a648]">✦</span> Offre de Noël
            </p>
            <h2 id="cc-offer-title" className="font-title mt-1 text-[1.65rem] font-bold leading-tight text-[#24173D]">Un séjour à glisser sous le sapin</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5b4d6b]">
              Pour Noël, offrez-leur une colo : {promo.value}&nbsp;% de moins sur le prix du séjour, cumulable avec la remise fratrie. Offre valable jusqu&apos;au {promoCampaignEndLabel()} inclus.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-[#e0c9d6] bg-[#fdf6f9] px-4 py-3">
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[#8a7a99]">Votre code</p>
              <p className="font-title text-2xl font-bold tracking-[0.08em] text-[#24173D]">{promo.code}</p>
            </div>
            <button type="button" onClick={copy}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#e0c9d6] bg-white px-4 text-sm font-bold text-[#24173D] transition hover:border-[#B8336A] hover:text-[#B8336A]">
              {copied ? <><FaCheck aria-hidden="true" className="text-green-600" /> Copié</> : <><FaRegCopy aria-hidden="true" /> Copier</>}
            </button>
          </div>

          {featured && (
            <Link href={sejourPath(featured)} onClick={choose}
              className="group flex items-center justify-between gap-3 rounded-2xl border border-[#f1e8ef] px-4 py-3 transition hover:border-[#e0c9d6] hover:bg-[#fdf6f9]">
              <span className="min-w-0">
                <span className="block text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[#8a7a99]">Le séjour de cet hiver</span>
                <span className="block truncate text-base font-bold text-[#24173D] group-hover:text-[#B8336A]">{featured.name || featured.id}</span>
                <span className="block truncate text-xs text-[#8a7a99]">{[formatSessionsLabel(featured.dates), formatAgesLabel(featured.ageGroups)].filter(Boolean).join(" · ")}</span>
              </span>
              <FaArrowRight aria-hidden="true" className="shrink-0 text-xs text-[#B8336A] transition group-hover:translate-x-1" />
            </Link>
          )}

          {list.length > 1 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-[#8a7a99]">Choisissez un séjour, le code sera ajouté à votre réservation :</p>
              <ul className="divide-y divide-[#f1e8ef] overflow-hidden rounded-2xl border border-[#f1e8ef]">
                {list.map((sejour) => (
                  <li key={sejour.id}>
                    <Link href={sejourPath(sejour)} onClick={choose}
                      className="group flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-[#fdf6f9]">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-[#24173D] group-hover:text-[#B8336A]">{sejour.name || sejour.id}</span>
                        <span className="block truncate text-xs text-[#8a7a99]">{formatSessionsLabel(sejour.dates)}</span>
                      </span>
                      <FaArrowRight aria-hidden="true" className="shrink-0 text-xs text-[#B8336A] transition group-hover:translate-x-1" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href={featured ? sejourPath(featured) : "/sejours"} onClick={choose}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#B8336A] px-6 text-sm font-bold text-white shadow-sm transition hover:bg-[#9c2a59]">
              {featured ? "Réserver ce séjour" : "Voir tous les séjours"} <FaArrowRight aria-hidden="true" className="text-xs" />
            </Link>
            <button type="button" onClick={close} className="text-sm font-semibold text-[#8a7a99] underline-offset-2 hover:text-[#24173D] hover:underline">Plus tard</button>
          </div>
        </div>
      </div>
    </div>
  );
}
