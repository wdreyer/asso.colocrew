"use client";

import { useEffect, useRef, useState } from "react";
import { CAF_SECTION_ID, cafFieldsNeeded } from "@/src/lib/reservationQuote";

export default function FamilyCafSection({ token, fields, legal, onSaved }) {
  const section = useRef(null);
  const [qf, setQf] = useState("");
  const [number, setNumber] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const known = cafFieldsNeeded(legal);
  const hasMissing = Boolean(fields?.qf || fields?.number);

  useEffect(() => {
    if (window.location.hash === "#" + CAF_SECTION_ID) section.current?.scrollIntoView({ block: "start" });
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSending(true);
    try {
      const response = await fetch("/api/reservation/" + encodeURIComponent(token), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete-caf", qf, number }),
      });
      const result = await response.json();
      if (!response.ok || !result.complete) throw new Error(result.error || "La transmission a échoué. Réessayez.");
      setSubmitted(true);
      onSaved();
    } catch (failure) {
      setError(failure.message || "La transmission a échoué. Réessayez.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section id={CAF_SECTION_ID} ref={section} aria-labelledby="titre-informations-caf"
      className="mb-6 scroll-mt-32 rounded-xl border border-[#dce9e0] bg-[#f7fbf8] p-4 sm:p-5">
      <h2 id="titre-informations-caf" className="mb-2 text-lg font-semibold text-[#166534]">Mes informations CAF</h2>
      {(!known.qf || !known.number) && (
        <dl className="mb-3 grid gap-2 text-sm sm:grid-cols-2">
          {!known.qf && <div><dt className="font-semibold">Quotient familial</dt><dd>{legal.qf} €</dd></div>}
          {!known.number && <div><dt className="font-semibold">Numéro d’allocataire CAF</dt><dd>{legal.cafOrSecu}</dd></div>}
        </dl>
      )}
      {submitted ? (
        <p role="status">Vos informations ont été transmises. L’équipe ColoCrew peut maintenant vérifier vos droits.</p>
      ) : hasMissing ? (
        <form className="grid gap-3" onSubmit={submit}>
          <p>Complétez les informations manquantes si vous souhaitez que ColoCrew vérifie vos droits à une aide CAF.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.qf && <label className="grid gap-1 font-semibold">
              Quotient familial (€)
              <input required inputMode="decimal" maxLength={9}
                className="rounded-lg border border-[#aa9bbd] bg-white px-3 py-2 font-normal"
                value={qf} onChange={(event) => setQf(event.target.value)} />
            </label>}
            {fields.number && <label className="grid gap-1 font-semibold">
              Numéro d’allocataire CAF
              <input required inputMode="numeric" maxLength={10}
                className="rounded-lg border border-[#aa9bbd] bg-white px-3 py-2 font-normal"
                value={number} onChange={(event) => setNumber(event.target.value)} />
            </label>}
          </div>
          {error && <p role="alert" className="text-[#9f2345]">{error}</p>}
          <button type="submit" disabled={sending}
            className="justify-self-start rounded-full bg-[#a82d61] px-5 py-2 font-semibold text-white hover:bg-[#8e2453] disabled:opacity-60">
            {sending ? "Transmission…" : "Transmettre à ColoCrew"}
          </button>
        </form>
      ) : (
        <p>{fields ? "Vos informations CAF sont renseignées." : "Contactez ColoCrew pour compléter les informations de ce dossier."}</p>
      )}
    </section>
  );
}
