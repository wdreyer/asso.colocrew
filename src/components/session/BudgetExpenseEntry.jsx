"use client";

import { useEffect, useRef, useState } from "react";
import { FaPaperclip } from "react-icons/fa";
import { buttonPrimary, buttonSecondary, inputClass, labelClass } from "@/src/components/espace/ui";
import { SESSION_FILE_ACCEPT } from "@/src/lib/sessionOperations";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem, validateSessionFile } from "./SessionOperationsUi";

export default function BudgetExpenseEntry({ url, posts, initialPost, office, suggested, onSave, onCancel }) {
  const operationId = useRef("");
  const focus = useRef(null);
  const panel = useRef(null);
  const [postId, setPostId] = useState(initialPost || (posts.length === 1 ? posts[0].id : "") || (office && !posts.length ? "new" : ""));
  const [state, setState] = useState({ busy: false, error: "" });
  const newPost = postId === "new";

  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
    focus.current?.focus({ preventScroll: true });
  }, []);

  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    const data = new FormData(event.currentTarget);
    setState({ busy: true, error: "" });
    try {
      if (!office || data.get("file")?.size) validateSessionFile(data.get("file"));
      if (newPost) data.delete("postId");
      if (!data.get("date")) data.set("date", new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }));
      operationId.current ||= crypto.randomUUID();
      data.set("id", operationId.current);
      await fetchSessionResource(url, { method: "POST", body: data });
      onSave();
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  return (
    <form ref={panel} aria-label="Nouvelle dépense" className="scroll-mt-28 rounded-2xl border border-[#e7d4e4] bg-[#fdf8fb] p-4 sm:p-5" onSubmit={save} onChange={() => { operationId.current = ""; }}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-[#24173D]">Nouvelle dépense <span className="font-normal text-[#6b5c7b]">· {office ? "Siège" : "Direction"}</span></h3>
        <button type="button" className="min-h-8 px-2 text-sm font-bold text-[#6b5c7b] hover:text-[#9c2a59]" onClick={onCancel} disabled={state.busy}>Fermer</button>
      </div>
      <fieldset disabled={state.busy} className="grid min-w-0 items-start gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {posts.length > 0 && (
          <div className="min-w-0">
            <label htmlFor="budget-entry-post" className={labelClass}>Poste</label>
            <select id="budget-entry-post" ref={!postId ? focus : null} name="postId" value={postId} onChange={(event) => setPostId(event.target.value)} className={inputClass} required>
              <option value="" disabled>Choisir un poste</option>
              {posts.map((post) => <option key={post.id} value={post.id}>{post.label}</option>)}
              {office && <option value="new">Créer un poste siège</option>}
            </select>
          </div>
        )}
        {office && newPost && (
          <label>
            <span className={labelClass}>Nom du nouveau poste</span>
            <input ref={focus} name="newPostLabel" maxLength={80} required list="budget-suggested-posts" placeholder="Ex. Salaires et charges RH" className={inputClass} />
            <datalist id="budget-suggested-posts">
              {suggested.map((label) => <option key={label} value={label} />)}
            </datalist>
          </label>
        )}
        <label>
          <span className={labelClass}>Montant (€)</span>
          <input ref={postId && !newPost ? focus : null} name="amount" required inputMode="decimal" maxLength={9} placeholder="0,00" className={inputClass + " font-semibold tabular-nums"} />
        </label>
        {!office && (
          <label className="min-w-0 sm:col-span-2">
            <span className={labelClass + " flex items-center gap-1.5"}><FaPaperclip aria-hidden="true" /> Justificatif</span>
            <input name="file" type="file" accept={SESSION_FILE_ACCEPT} required className={inputClass + " text-sm file:mr-2 file:font-semibold"} />
          </label>
        )}
        <details className="sm:col-span-2">
          <summary className="w-fit cursor-pointer py-1 text-sm font-bold text-[#942957]">{office ? "Libellé, date ou justificatif" : "Libellé et date"}</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelClass}>Libellé (facultatif)</span>
              <input name="label" maxLength={140} className={inputClass} />
            </label>
            <label className="max-w-52">
              <span className={labelClass}>Date</span>
              <input name="date" type="date" defaultValue={new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })} className={inputClass} />
            </label>
            {office && (
              <label className="min-w-0 sm:col-span-2">
                <span className={labelClass}>Justificatif (facultatif)</span>
                <input name="file" type="file" accept={SESSION_FILE_ACCEPT} className={inputClass + " text-sm file:mr-2 file:font-semibold"} />
              </label>
            )}
          </div>
        </details>
      </fieldset>
      <div className="mt-3 space-y-3">
        <SessionProblem error={state.error} />
        <button type="submit" className={buttonPrimary} disabled={state.busy}>{state.busy ? "Enregistrement…" : "Enregistrer la dépense"}</button>
      </div>
    </form>
  );
}
