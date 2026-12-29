"use client";

import { useState } from "react";
import { buttonPrimary, buttonSecondary, Card } from "@/src/components/espace/ui";
import { downloadRegistrationDossier, reservationChildren } from "@/src/lib/registrationDossierPdf";
import RegistrationDossierForm from "./RegistrationDossierForm";

/**
 * Dossier d'inscription (fiche d'inscription, fiche sanitaire, charte), un par enfant : à remplir en ligne
 * ou à télécharger pré-rempli pour l'imprimer. Les deux donnent le même PDF.
 */
export default function FamilyRegistrationDossier({ reservation, token, onSent }) {
  const [busy, setBusy] = useState(-1);
  const [open, setOpen] = useState(-1);
  const [error, setError] = useState("");
  const children = reservationChildren(reservation);
  if (!children.length) return null;

  const download = async (index) => {
    setBusy(index);
    setError("");
    try {
      await downloadRegistrationDossier(reservation, index);
    } catch {
      setError("Le dossier n’a pas pu être créé. Réessayez dans un instant.");
    } finally {
      setBusy(-1);
    }
  };

  const nameOf = (child, index) => [child.firstName || child.prenom, child.lastName || child.nom].filter(Boolean).join(" ") || "Enfant " + (index + 1);

  return (
    <Card className="mb-6" as="section">
      <h2 className="text-xl font-bold text-[#24173D]">Dossier d’inscription</h2>
      <p className="mt-1 text-sm text-[#6b5c7b]">
        Fiche d’inscription, fiche sanitaire et charte du participant. <strong>Remplissez-le en ligne</strong> et signez à l’écran : il est
        envoyé directement à ColoCrew. Vous pouvez aussi le <strong>télécharger</strong>, déjà complété avec les informations de votre
        réservation, l’imprimer, le remplir à la main et le déposer dans les pièces du dossier.
      </p>
      <ul className="mt-4 space-y-3">
        {children.map((child, index) => (
          <li key={index} className="rounded-xl border border-[#ece3f3] p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-bold text-[#24173D]">{nameOf(child, index)}</p>
              <div className="flex flex-wrap gap-2">
                {open !== index && <button type="button" className={buttonPrimary} onClick={() => setOpen(index)}>Remplir en ligne</button>}
                <button type="button" className={buttonSecondary} disabled={busy !== -1} onClick={() => download(index)}>
                  {busy === index ? "Création du PDF…" : "Télécharger le PDF à imprimer"}
                </button>
              </div>
            </div>
            {open === index && (
              <RegistrationDossierForm key={index} reservation={reservation} token={token} childIndex={index} onClose={() => setOpen(-1)} onSent={onSent} />
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </Card>
  );
}
