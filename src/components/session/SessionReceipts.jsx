"use client";

import { useRef, useState } from "react";
import { FaHandHoldingUsd, FaPlus } from "react-icons/fa";
import { Badge, buttonPrimary, buttonSecondary, Card, inputClass } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem, shortDate } from "./SessionOperationsUi";

const field = inputClass + " !px-3 !py-2 !text-sm";
const caption = "mb-1 block text-xs font-bold text-[#584369]";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const SOURCES = { family: { label: "Famille", tone: "info" }, funder: { label: "Aide", tone: "pink" }, other: { label: "Autre", tone: "neutral" } };

function IncomeForm({ url, onSaved, onClose }) {
  const operation = useRef("");
  const [state, setState] = useState({ busy: false, error: "" });
  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    const form = new FormData(event.currentTarget);
    operation.current ||= crypto.randomUUID();
    setState({ busy: true, error: "" });
    try {
      await updateSessionResource(url, {
        action: "addIncome", id: operation.current, date: form.get("date"), label: form.get("label"),
        from: form.get("from"), reference: form.get("reference"), amount: String(form.get("amount") || "").replace(",", "."),
      });
      operation.current = "";
      onSaved("Recette ajoutée.");
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }
  return (
    <form onSubmit={save} onChange={() => { operation.current = ""; }} className="space-y-3 border-t border-[#eee6f3] bg-[#fbf6fb] px-4 py-3 sm:px-5">
      <fieldset disabled={state.busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-[9.5rem_minmax(0,1.4fr)_minmax(0,1fr)_8rem_minmax(0,0.8fr)]">
        <label className="min-w-0"><span className={caption}>Reçu le</span><input name="date" type="date" defaultValue={today()} max={today()} required className={field} /></label>
        <label className="min-w-0"><span className={caption}>Libellé</span><input name="label" required maxLength={140} placeholder="Ex. Virement du foyer pour 3 jeunes" className={field} /></label>
        <label className="min-w-0"><span className={caption}>De la part de</span><input name="from" maxLength={80} placeholder="Ex. Mairie, ASE, CAF…" className={field} /></label>
        <label className="min-w-0"><span className={caption}>Montant (€)</span><input name="amount" required inputMode="decimal" maxLength={10} placeholder="0,00" className={field + " font-bold tabular-nums"} /></label>
        <label className="min-w-0"><span className={caption}>Référence</span><input name="reference" maxLength={80} placeholder="Facultatif" className={field} /></label>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonSecondary} onClick={onClose} disabled={state.busy}>Fermer</button>
        <button type="submit" className={buttonPrimary} disabled={state.busy}>{state.busy ? "Enregistrement…" : "Ajouter la recette"}</button>
      </div>
      <SessionProblem error={state.error} />
    </form>
  );
}

function CancelIncome({ url, item, onChange }) {
  const [state, setState] = useState({ busy: false, error: "" });
  return (
    <button type="button" disabled={state.busy} title={state.error || "Annuler cette recette"}
      className="rounded-lg px-2 py-1 text-xs font-bold text-[#942957] hover:bg-[#f8edf4] disabled:opacity-50"
      onClick={async () => {
        if (!window.confirm("Annuler la recette « " + item.label + " » ?")) return;
        setState({ busy: true, error: "" });
        try {
          await updateSessionResource(url, { action: "cancelIncome", id: item.id });
          onChange("Recette annulée.");
        } catch (error) {
          setState({ busy: false, error: error.message });
        }
      }}>{state.error ? "Réessayer" : "Annuler"}</button>
  );
}

/** Argent reçu pour la session, quel que soit le payeur, et enfants validés. */
export default function SessionReceipts({ url, receipts, canManage, onChange }) {
  const [adding, setAdding] = useState(false);
  const { received, totalCents, validatedChildren, sales } = receipts;
  return (
    <Card className="!p-0" as="section">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold"><FaHandHoldingUsd aria-hidden="true" className="text-[#15803d]" />Recettes</h3>
          <p className="text-sm text-[#6b5c7b]">
            <strong className="tabular-nums text-[#24173D]">{formatBudgetAmount(totalCents)}</strong> reçus · {validatedChildren} {validatedChildren > 1 ? "enfants validés" : "enfant validé"}
            {sales && <> · <strong className="tabular-nums text-[#24173D]">{formatBudgetAmount(sales.validatedCents)}</strong> de ventes validées, dont {formatBudgetAmount(sales.validatedRemainingCents)} à encaisser</>}
          </p>
        </div>
        {canManage && !adding && (
          <button type="button" className={buttonSecondary} onClick={() => setAdding(true)}><FaPlus aria-hidden="true" className="size-3" /> Autre recette</button>
        )}
      </div>
      {adding && <IncomeForm url={url} onClose={() => setAdding(false)} onSaved={(text) => { setAdding(false); onChange(text); }} />}
      {!received.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun paiement reçu pour l’instant.</p> : (
        <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
          {received.map((item) => (
            <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:px-5 lg:grid-cols-[5.5rem_minmax(0,1fr)_6rem_7.5rem_5rem]">
              <span className="col-span-2 text-xs text-[#6b5c7b] lg:col-span-1 lg:text-sm">{item.date ? shortDate(item.date) : "—"}</span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{item.label}</p>
                {item.detail && <p className="truncate text-xs text-[#6b5c7b]">{item.detail}</p>}
              </div>
              <div className="hidden lg:block"><Badge tone={SOURCES[item.source].tone}>{SOURCES[item.source].label}</Badge></div>
              <p className="text-right text-sm font-bold tabular-nums text-[#15803d]">+ {formatBudgetAmount(item.amountCents)}</p>
              <div className="col-span-2 flex justify-end lg:col-span-1">{canManage && item.cancellable && <CancelIncome url={url} item={item} onChange={onChange} />}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
