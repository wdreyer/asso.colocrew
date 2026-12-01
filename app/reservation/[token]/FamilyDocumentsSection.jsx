
"use client";

import { useEffect, useRef, useState } from "react";
import { buttonPrimary, Card, inputClass, labelClass } from "@/src/components/espace/ui";
import { DocumentStatus, SessionFileInput, SessionProblem, shortDate, validateSessionFile } from "@/src/components/session/SessionOperationsUi";
import { CHILD_DOCUMENT_TYPES } from "@/src/lib/sessionOperations";
import { sessionResponse } from "@/src/lib/sessionOperationsClient";
import FamilyDocumentVerification from "./FamilyDocumentVerification";

export default function FamilyDocumentsSection({ token }) {
  const url = "/api/reservation/" + encodeURIComponent(token) + "/documents";
  const operationId = useRef("");
  const [version, setVersion] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [upload, setUpload] = useState({ busy: false, error: "", notice: "" });
  const refresh = () => setVersion((previous) => previous + 1);

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal }).then(sessionResponse).then((result) => {
      if (!controller.signal.aborted) {
        setData(result);
        setError("");
      }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [url, version]);

  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    setUpload({ busy: true, error: "", notice: "" });
    try {
      validateSessionFile(body.get("file"));
      operationId.current ||= crypto.randomUUID();
      body.set("id", operationId.current);
      await sessionResponse(await fetch(url, { method: "POST", body }));
      operationId.current = "";
      setUpload({ busy: false, error: "", notice: "Votre pièce a bien été déposée." });
      form.reset();
      refresh();
    } catch (failure) {
      setUpload({ busy: false, error: failure.message, notice: "" });
    }
  };

  if (data && (!data.available || (!data.needsVerification && !data.canUpload))) return null;
  return (
    <Card className="mb-6 scroll-mt-24" as="section">
      <div id="pieces">
        <h2 className="text-xl font-bold text-[#24173D]">Pièces du dossier</h2>
        <p className="mt-1 text-sm text-[#6b5c7b]">Déposez ici les documents de chaque enfant. La direction du séjour pourra les consulter une fois l’inscription confirmée.</p>
      </div>
      <div className="mt-4"><SessionProblem error={error} retry={refresh} /></div>
      {!data && !error && <p className="mt-2 text-sm text-[#6b5c7b]" role="status">Chargement des pièces…</p>}
      {data?.needsVerification && <FamilyDocumentVerification url={url} canVerify={data.canVerify} onVerified={refresh} />}
      {data?.canUpload && (
        <>
          <form onSubmit={submit} onChange={() => { operationId.current = ""; }} className="space-y-3">
            <fieldset disabled={upload.busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label>
                <span id="family-document-child-label" className={labelClass}>Enfant</span>
                <select required name="childKey" aria-labelledby="family-document-child-label" className={inputClass} defaultValue={data.children.length === 1 ? data.children[0].key : ""}>
                  <option value="" disabled>Choisir un enfant</option>
                  {data.children.map((child) => <option key={child.key} value={child.key}>{child.name}</option>)}
                </select>
              </label>
              <label>
                <span id="family-document-type-label" className={labelClass}>Type de pièce</span>
                <select required name="type" aria-labelledby="family-document-type-label" className={inputClass} defaultValue="">
                  <option value="" disabled>Choisir un type de pièce</option>
                  {CHILD_DOCUMENT_TYPES.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
                </select>
              </label>
              <div className="min-w-0 sm:col-span-2"><SessionFileInput id="family-child-document" label="Fichier" /></div>
            </fieldset>
            <SessionProblem error={upload.error} />
            {upload.notice && <p role="status" className="text-sm font-bold text-green-800">{upload.notice}</p>}
            <button type="submit" className={buttonPrimary} disabled={upload.busy}>{upload.busy ? "Dépôt en cours…" : "Déposer la pièce"}</button>
          </form>
          {!!data.documents.length && (
            <div className="mt-5 border-t border-[#ece3f3] pt-4">
              <h3 className="font-bold text-[#24173D]">Pièces déposées</h3>
              <ul className="mt-2 space-y-3">
                {data.documents.map((item) => (
                  <li key={item.id} className="rounded-xl border border-[#ece3f3] p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#24173D]">{CHILD_DOCUMENT_TYPES.find((type) => type.key === item.type)?.label || "Document"} · {item.childName}</p>
                        <a className="break-all text-sm font-bold text-[#9c2a59] underline" download rel="noreferrer" href={url + "?fichier=" + item.id}>{item.fileName}</a>
                        {item.createdAt && <p className="mt-1 text-xs text-[#6b5c7b]">Déposé le {shortDate(item.createdAt)}</p>}
                      </div>
                      <DocumentStatus status={item.status} />
                    </div>
                    {item.reviewNote && <p className="mt-2 text-sm text-red-700">{item.reviewNote}</p>}
                    {item.needsAssignment && item.status !== "rejected" && <p className="mt-2 text-sm text-[#6b5c7b]">La fiche de l’enfant a changé. Vous pouvez redéposer la pièce sous le nom affiché dans le formulaire.</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
