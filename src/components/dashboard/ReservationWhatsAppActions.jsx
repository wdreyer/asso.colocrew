"use client";

import { useState } from "react";
import { dashboardFetch } from "@/src/lib/dashboardFetch";

export default function ReservationWhatsAppActions({
  reservationId, phone, text, template, pricingVersion, includeCaf, disabled, attachments, onConfirmed,
}) {
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const payload = { reservationId, phone, text, template, pricingVersion, includeCaf, attachments };
  const fingerprint = JSON.stringify(payload);
  const matchesMessage = prepared?.fingerprint === fingerprint;
  const draft = matchesMessage || prepared?.opened ? prepared : null;

  async function sendRequest(input) {
    const response = await dashboardFetch("/api/reservations/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  async function prepare() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const requestId = crypto.randomUUID();
      const data = await sendRequest({ ...payload, requestId, action: "prepare" });
      setPrepared({ fingerprint, requestId, href: data.href, opened: false });
    } catch (failure) {
      setError(failure.message || "Impossible de préparer le message WhatsApp.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await sendRequest({ reservationId, requestId: draft.requestId, action: "confirm" });
      setPrepared(null);
      setMessage("Envoi WhatsApp enregistré dans l’historique.");
      onConfirmed?.();
    } catch (failure) {
      setError(failure.message || "Impossible d’enregistrer l’envoi WhatsApp.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="crm-whatsapp-actions">
      {!phone && <p className="crm-hint">Renseignez le téléphone de la famille dans le dossier pour utiliser WhatsApp.</p>}
      {attachments && phone && <p className="crm-hint">Téléchargez les deux PDF, puis joignez-les dans WhatsApp avant de confirmer l’envoi.</p>}
      <div className="dash-row-actions">
        {draft ? (
          <>
            {matchesMessage && <a className="dash-btn crm-whatsapp-primary" href={draft.href} target="_blank" rel="noopener noreferrer"
              onClick={() => setPrepared((previous) => ({ ...previous, opened: true }))}>Ouvrir WhatsApp</a>}
            <button type="button" className="dash-btn" disabled={busy || !draft.opened} onClick={confirm}>
              {busy ? "Enregistrement…" : attachments ? "J’ai envoyé le message et joint les PDF" : "J’ai envoyé le message"}
            </button>
            <button type="button" className="dash-btn" disabled={busy} onClick={() => setPrepared(null)}>Reprendre la rédaction</button>
          </>
        ) : (
          <button type="button" className="dash-btn crm-whatsapp-primary" disabled={disabled || busy || !phone || !text.trim()} onClick={prepare}>
            {busy ? "Préparation…" : "Préparer pour WhatsApp"}
          </button>
        )}
      </div>
      {draft && <p className="crm-hint">Envoyez le message depuis WhatsApp, puis confirmez ici. Le CRM conserve le texte préparé.</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
