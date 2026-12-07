"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { FaCheck, FaPaperclip, FaPlus } from "react-icons/fa";
import { buttonPrimary, inputClass } from "@/src/components/espace/ui";
import { budgetPostPayer, formatBudgetAmount, SESSION_FILE_ACCEPT } from "@/src/lib/sessionOperations";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem, validateSessionFile } from "./SessionOperationsUi";

const field = inputClass + " !px-3 !py-2 !text-sm";
const caption = "mb-1 block text-xs font-bold text-[#584369]";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** "12,50" → 1250, ou 0 si la saisie n'est pas encore un montant. */
function typedCents(text) {
  const value = Number(String(text).trim().replace(",", "."));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

/**
 * Saisie rapide, toujours ouverte : poste, montant, et c'est parti. Après l'enregistrement, le poste,
 * la date et la personne restent choisis et le curseur revient sur le montant pour la dépense suivante.
 */
export default function BudgetExpenseEntry({ url, lines, office, me, people, suggested, postId, onPostChange, focusSignal, onSaved }) {
  const form = useRef(null);
  const amountInput = useRef(null);
  const operationId = useRef("");
  const [amount, setAmount] = useState("");
  const [fileKey, setFileKey] = useState(0);
  const [state, setState] = useState({ busy: false, error: "", done: "" });
  const newPost = postId === "new";
  const post = lines.find((line) => line.id === postId);
  const cents = typedCents(amount);
  const groups = office ? [["office", "Siège"], ["direction", "Direction"]] : [["direction", ""]];

  useEffect(() => {
    if (!focusSignal) return;
    form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    amountInput.current?.focus({ preventScroll: true });
  }, [focusSignal]);

  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    setState({ busy: true, error: "", done: "" });
    try {
      if (!office || file?.size) validateSessionFile(file);
      else data.delete("file");
      if (newPost) data.delete("postId");
      if (!data.get("date")) data.set("date", today());
      operationId.current ||= crypto.randomUUID();
      data.set("id", operationId.current);
      const result = await fetchSessionResource(url, { method: "POST", body: data });
      operationId.current = "";
      const target = newPost ? String(data.get("newPostLabel") || "") : post?.label;
      setAmount("");
      setFileKey((key) => key + 1);
      const labelInput = form.current?.elements.namedItem("label");
      if (labelInput) labelInput.value = "";
      if (newPost && result?.postId) onPostChange(result.postId);
      setState({ busy: false, error: "", done: formatBudgetAmount(cents) + " ajoutés sur « " + target + " »" + (office ? "." : ", envoyés au siège pour vérification.") });
      amountInput.current?.focus({ preventScroll: true });
      onSaved();
    } catch (error) {
      setState({ busy: false, error: error.message, done: "" });
    }
  }

  return (
    <form ref={form} aria-labelledby="budget-entry-title" onSubmit={save} onChange={() => { operationId.current = ""; }}
      className="scroll-mt-28 rounded-2xl border-2 border-[#efd3e2] bg-[#fdf8fb] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="budget-entry-title" className="flex items-center gap-2 text-base font-bold text-[#24173D]">
          <FaPlus aria-hidden="true" className="size-3 text-[#B8336A]" /> Ajouter une dépense
        </h3>
        <p className="text-xs text-[#6b5c7b]">{office ? "Saisie du siège : validée directement." : "Justificatif obligatoire · vérifiée ensuite par le siège."}</p>
      </div>
      <fieldset disabled={state.busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.7fr)_minmax(0,1.3fr)]">
        <div className="min-w-0">
          <label htmlFor="budget-entry-post" className={caption}>Poste</label>
          <select id="budget-entry-post" name="postId" value={postId} onChange={(event) => onPostChange(event.target.value)} className={field} required>
            <option value="" disabled>Choisir un poste</option>
            {groups.map(([key, title]) => {
              const items = lines.filter((line) => budgetPostPayer(line) === key);
              if (!items.length) return null;
              const options = items.map((line) => (
                <option key={line.id} value={line.id}>{line.label} · reste {formatBudgetAmount(line.availableCents)}</option>
              ));
              return title ? <optgroup key={key} label={title}>{options}</optgroup> : <Fragment key={key}>{options}</Fragment>;
            })}
            {office && <option value="new">+ Nouveau poste siège…</option>}
          </select>
          {post && (
            <p className={"mt-1 text-xs tabular-nums " + (post.availableCents - cents < 0 ? "font-bold text-red-700" : "text-[#6b5c7b]")}>
              Reste {formatBudgetAmount(post.availableCents)}{cents > 0 && " → " + formatBudgetAmount(post.availableCents - cents) + " après"}
            </p>
          )}
        </div>
        {newPost && (
          <label className="min-w-0 sm:col-span-2 lg:col-span-1 lg:row-start-2">
            <span className={caption}>Nom du nouveau poste</span>
            <input name="newPostLabel" maxLength={80} required autoFocus list="budget-suggested-posts" placeholder="Ex. Salaires et charges RH" className={field} />
            <datalist id="budget-suggested-posts">{suggested.map((label) => <option key={label} value={label} />)}</datalist>
          </label>
        )}
        <label className="min-w-0">
          <span className={caption}>Montant (€)</span>
          <input ref={amountInput} name="amount" value={amount} onChange={(event) => setAmount(event.target.value)} required
            inputMode="decimal" maxLength={9} placeholder="0,00" autoComplete="off" className={field + " font-bold tabular-nums"} />
        </label>
        <label className="min-w-0 sm:col-span-2 lg:col-span-1">
          <span className={caption}>Libellé</span>
          <input name="label" maxLength={140} placeholder="Ex. Courses Intermarché" autoComplete="off" className={field} />
        </label>
      </fieldset>
      <fieldset disabled={state.busy} className="mt-3 grid min-w-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[9.5rem_minmax(0,1fr)_minmax(0,1.3fr)_auto]">
        <label className="min-w-0">
          <span className={caption}>Date</span>
          <input name="date" type="date" defaultValue={today()} className={field} />
        </label>
        <label className="min-w-0">
          <span className={caption}>Dépensé par</span>
          <input name="spentBy" defaultValue={me} maxLength={80} list="budget-people" autoComplete="off" className={field} />
          <datalist id="budget-people">{people.map((name) => <option key={name} value={name} />)}</datalist>
        </label>
        <label className="min-w-0 sm:col-span-2 lg:col-span-1">
          <span className={caption + " flex items-center gap-1"}><FaPaperclip aria-hidden="true" /> Justificatif{office ? " (facultatif)" : ""}</span>
          <input key={fileKey} name="file" type="file" accept={SESSION_FILE_ACCEPT} required={!office}
            className={field + " !py-1.5 file:mr-2 file:rounded-lg file:border-0 file:bg-[#f3e6ef] file:px-2 file:py-1 file:font-semibold file:text-[#942957]"} />
        </label>
        <button type="submit" className={buttonPrimary + " sm:col-span-2 lg:col-span-1"}>{state.busy ? "Enregistrement…" : "Ajouter"}</button>
      </fieldset>
      <div aria-live="polite" className="mt-2 empty:hidden">
        {state.done && <p className="flex items-center gap-2 text-sm font-semibold text-green-800"><FaCheck aria-hidden="true" /> {state.done}</p>}
      </div>
      <SessionProblem error={state.error} />
    </form>
  );
}
