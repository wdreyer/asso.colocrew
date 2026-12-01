
"use client";

import { useState } from "react";
import { buttonPrimary, buttonSecondary, inputClass, labelClass } from "@/src/components/espace/ui";
import { sessionResponse } from "@/src/lib/sessionOperationsClient";
import { SessionProblem } from "@/src/components/session/SessionOperationsUi";

export default function FamilyDocumentVerification({ url, canVerify, onVerified }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (action, code) => {
    setBusy(true);
    setError("");
    try {
      await sessionResponse(await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, code }),
      }));
      if (action === "send-code") setSent(true);
      else onVerified();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  if (!canVerify) return <p className="text-sm text-[#6b5c7b]">Contactez ColoCrew pour renseigner l’adresse e-mail du dossier et déposer vos pièces.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#6b5c7b]">Confirmez votre accès avec un code envoyé à l’adresse e-mail du dossier.</p>
      {sent ? (
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          act("verify-code", new FormData(event.currentTarget).get("code"));
        }}>
          <p role="status" className="text-sm font-bold text-green-800">Le code a été envoyé par e-mail.</p>
          <label className="block max-w-xs">
            <span className={labelClass}>Code reçu par e-mail</span>
            <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className={inputClass} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonPrimary} disabled={busy}>Vérifier le code</button>
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => act("send-code")}>Renvoyer le code</button>
          </div>
        </form>
      ) : <button type="button" className={buttonPrimary} disabled={busy} onClick={() => act("send-code")}>{busy ? "Envoi…" : "Recevoir un code par e-mail"}</button>}
      <SessionProblem error={error} />
    </div>
  );
}
