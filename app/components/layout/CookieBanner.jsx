"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CONSENT_CATEGORIES, OPEN_CONSENT_EVENT, isTrackedPath, readConsent, saveConsent } from "@/src/lib/consent";

/**
 * Bandeau de consentement (CNIL) : « Tout refuser » est aussi visible et aussi simple que « Tout
 * accepter ». Fixé en bas de l'écran (aucun décalage de la page), il ne bloque pas la navigation.
 * « Gérer mes cookies » (pied de page) le rouvre sur le détail des catégories.
 */

const button = "min-h-11 flex-1 rounded-full px-5 py-2.5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8336A]";
const choice = button + " bg-[#B8336A] text-white hover:bg-[#982a57]";
const secondary = button + " border-2 border-[#B8336A] bg-white text-[#B8336A] hover:bg-[#fff0f6]";

export default function CookieBanner() {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [selected, setSelected] = useState({ ads: false });
  const titleRef = useRef(null);

  useEffect(() => {
    if (!readConsent()) setOpen(true);
    const reopen = () => {
      setSelected({ ads: readConsent()?.ads === true });
      setDetails(true);
      setOpen(true);
      // Ouvert depuis le pied de page : le focus va au bandeau.
      setTimeout(() => titleRef.current?.focus(), 0);
    };
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
  }, []);

  if (!open || !isTrackedPath(pathname)) return null;

  const decide = (value) => {
    saveConsent(value);
    setOpen(false);
    setDetails(false);
  };

  return (
    <section role="dialog" aria-modal="false" aria-labelledby="cookie-banner-title" aria-describedby="cookie-banner-text"
      className="fixed inset-x-0 bottom-[var(--bottom-bar-height,0px)] z-[70] border-t border-[#ecd9e4] bg-white text-[#24173D] shadow-[0_-10px_30px_rgba(36,23,61,0.16)] sm:inset-x-auto sm:bottom-[calc(var(--bottom-bar-height,0px)+1rem)] sm:left-4 sm:max-w-md sm:rounded-2xl sm:border">
      <div className="max-h-[calc(80vh-var(--bottom-bar-height,0px))] overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-5">
        <h2 id="cookie-banner-title" ref={titleRef} tabIndex={-1} className="text-base font-bold outline-none">Vos choix sur les cookies</h2>
        <p id="cookie-banner-text" className="mt-1.5 text-sm leading-relaxed text-[#514361]">
          Avec votre accord, nous mesurons l’efficacité de nos annonces Google (programme Ad Grants pour les associations).
          Sans accord, aucun traceur n’est déposé. Vous pouvez changer d’avis à tout moment avec « Gérer mes cookies », en bas de page.{" "}
          <Link href="/rgpd#cookies" className="font-bold text-[#B8336A] underline underline-offset-2">En savoir plus</Link>
        </p>

        {details && (
          <fieldset className="mt-3 space-y-2">
            <legend className="sr-only">Catégories de cookies</legend>
            {CONSENT_CATEGORIES.map((category) => (
              <label key={category.key} className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#ecd9e4] bg-[#fdf8fb] p-3">
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{category.label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-[#6b5c7b]">{category.description}</span>
                </span>
                <input type="checkbox" role="switch" checked={selected[category.key] === true}
                  onChange={(event) => setSelected((previous) => ({ ...previous, [category.key]: event.target.checked }))}
                  className="mt-1 size-5 shrink-0 accent-[#B8336A]" />
              </label>
            ))}
            <div className="rounded-xl border border-[#ecd9e4] p-3 text-xs leading-relaxed text-[#6b5c7b]">
              <span className="block text-sm font-bold text-[#24173D]">Nécessaires (toujours actifs)</span>
              Fonctionnement du site, réservation et mémorisation de vos choix. Aucun suivi publicitaire.
            </div>
          </fieldset>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={choice} onClick={() => decide({ ads: false })}>Tout refuser</button>
          <button type="button" className={choice} onClick={() => decide({ ads: true })}>Tout accepter</button>
          {details
            ? <button type="button" className={secondary + " basis-full"} onClick={() => decide(selected)}>Enregistrer mes choix</button>
            : <button type="button" className={secondary + " basis-full"} aria-expanded="false" onClick={() => { setSelected({ ads: readConsent()?.ads === true }); setDetails(true); }}>Personnaliser</button>}
        </div>
      </div>
    </section>
  );
}
