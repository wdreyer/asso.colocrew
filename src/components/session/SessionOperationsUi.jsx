
"use client";

import { useEffect, useState } from "react";
import { Badge, buttonPrimary, buttonSecondary, inputClass, labelClass, Notice } from "@/src/components/espace/ui";
import { SESSION_FILE_ACCEPT, SESSION_FILE_MAX } from "@/src/lib/sessionOperations";
import { downloadSessionResource, fetchSessionResource } from "@/src/lib/sessionOperationsClient";

const DOCUMENT_STATES = {
  received: { label: "Reçue", tone: "info" },
  accepted: { label: "Vérifiée", tone: "success" },
  rejected: { label: "À remplacer", tone: "danger" },
};

export function DocumentStatus({ status }) {
  const state = DOCUMENT_STATES[status] || DOCUMENT_STATES.received;
  return <Badge tone={state.tone}>{state.label}</Badge>;
}

export function shortDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" }).format(new Date(value));
}

export function validateSessionFile(file) {
  if (!file?.size) throw new Error("Sélectionnez un fichier.");
  if (file.size > SESSION_FILE_MAX) throw new Error("Le fichier dépasse la limite de 4 Mo.");
}

export function SessionFileInput({ label, id }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input id={id} type="file" name="file" accept={SESSION_FILE_ACCEPT} aria-describedby={id + "-help"} required className={inputClass + " text-sm file:mr-3 file:font-semibold"} />
      <p id={id + "-help"} className="mt-1 text-xs text-[#6b5c7b]">PDF ou photo (JPG, PNG, WebP, HEIC), 4 Mo par fichier.</p>
    </div>
  );
}

export function useSessionResource(url, interval = 0) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({ data: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetchSessionResource(url, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setState({ data, error: "" });
    }).catch((error) => {
      if (!controller.signal.aborted) setState((previous) => ({ ...previous, error: error.message }));
    });
    load();
    const timer = interval ? setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, interval) : null;
    return () => {
      controller.abort();
      if (timer) clearInterval(timer);
    };
  }, [url, version, interval]);
  return { ...state, refresh: () => setVersion((previous) => previous + 1) };
}

export function SessionProblem({ error, retry }) {
  return error ? (
    <div role="alert">
      <Notice tone="danger">{error} {retry && <button className="ml-1 font-bold underline" type="button" onClick={retry}>Actualiser</button>}</Notice>
    </div>
  ) : null;
}

export function PrivateDownload({ url, fileName, children }) {
  const [state, setState] = useState({ busy: false, error: "" });
  const click = async () => {
    setState({ busy: true, error: "" });
    try {
      await downloadSessionResource(url, fileName);
      setState({ busy: false, error: "" });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <div className="min-w-0">
      <button type="button" disabled={state.busy} className={buttonSecondary} onClick={click}>
        {state.busy ? "Téléchargement…" : children}
      </button>
      {state.error && <p role="alert" className="mt-1 text-sm text-red-700">{state.error}</p>}
    </div>
  );
}

export function ReviewActions({ onReview, acceptLabel = "Valider", rejectLabel, id, canAccept = true }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ busy: false, error: "" });
  const submit = async (accepted, note = "") => {
    setState({ busy: true, error: "" });
    try {
      await onReview(accepted, note);
      setOpen(false);
      setState({ busy: false, error: "" });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap gap-2">
        {canAccept && <button type="button" disabled={state.busy} className={buttonSecondary} onClick={() => submit(true)}>{acceptLabel}</button>}
        <button type="button" disabled={state.busy} aria-expanded={open} aria-controls={id} className={buttonSecondary} onClick={() => setOpen(!open)}>{rejectLabel}</button>
      </div>
      {open && (
        <form id={id} className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          submit(false, new FormData(event.currentTarget).get("note"));
        }}>
          <label className="block">
            <span className={labelClass}>Motif de la demande</span>
            <textarea name="note" rows={2} maxLength={300} required className={inputClass} />
          </label>
          <button type="submit" className={buttonPrimary} disabled={state.busy}>Confirmer</button>
        </form>
      )}
      <SessionProblem error={state.error} />
    </div>
  );
}
