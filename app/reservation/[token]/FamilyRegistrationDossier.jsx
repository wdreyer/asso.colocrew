"use client";

import { useState } from "react";
import { buttonSecondary, Card } from "@/src/components/espace/ui";
import { downloadRegistrationDossier, reservationChildren } from "@/src/lib/registrationDossierPdf";

/** Dossier d'inscription (fiche d'inscription, fiche sanitaire, charte) pré-rempli, un par enfant. */
export default function FamilyRegistrationDossier({ reservation }) {
  const [busy, setBusy] = useState(-1);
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

  return (
    <Card className="mb-6" as="section">
      <h2 className="text-xl font-bold text-[#24173D]">Dossier d’inscription</h2>
      <p className="mt-1 text-sm text-[#6b5c7b]">
        Téléchargez le dossier : les informations de votre réservation y sont déjà inscrites. Imprimez-le, complétez les
        parties restantes (santé, vaccins, personnes autorisées…), signez-le, puis déposez-le dans les pièces du dossier.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {children.map((child, index) => (
          <button key={index} type="button" className={buttonSecondary} disabled={busy !== -1} onClick={() => download(index)}>
            {busy === index ? "Création du dossier…" : "Télécharger le dossier" + (children.length > 1 ? " de " + (child.firstName || "l’enfant " + (index + 1)) : "")}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </Card>
  );
}
