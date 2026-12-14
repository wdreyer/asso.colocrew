"use client";

import { useEffect, useState } from "react";
import { FaCheckCircle, FaExclamationTriangle, FaLock, FaLockOpen } from "react-icons/fa";
import { Badge, buttonPrimary, buttonSecondary, Card, Loader } from "@/src/components/espace/ui";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { SessionProblem, shortDate } from "./SessionOperationsUi";

const euros = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value || 0);
const STATUS = { validated: { label: "Validé", tone: "success" }, pending: { label: "En attente", tone: "warning" }, waitlist: { label: "Liste d’attente", tone: "neutral" } };

async function send(url, body) {
  return fetchSessionResource(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/** Bandeau « ventes clôturées » ou bouton qui ouvre la vérification. */
export function SalesClosureStatus({ closure, bookingOpen, canManage, onOpen, url, onChange }) {
  const [state, setState] = useState({ busy: false, error: "" });
  if (closure) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900">
        <p className="flex items-center gap-2">
          <FaLock aria-hidden="true" />
          <span><strong>Ventes clôturées</strong>{closure.closedAt && " le " + shortDate(closure.closedAt)}{closure.closedBy?.name && " par " + closure.closedBy.name}
            {" · "}{closure.childCount} {closure.childCount > 1 ? "enfants" : "enfant"} · {euros(closure.totals?.total)} vendus. Le budget est calculé sur cet effectif final.</span>
        </p>
        {canManage && (
          <button type="button" disabled={state.busy} className={buttonSecondary} onClick={async () => {
            if (!window.confirm("Rouvrir les ventes ? Les réservations seront de nouveau ouvertes sur le site et le budget reviendra à l’effectif prévu.")) return;
            setState({ busy: true, error: "" });
            try {
              await send(url, { action: "reopen" });
              onChange("Ventes rouvertes : les réservations sont de nouveau ouvertes sur le site.");
            } catch (error) {
              setState({ busy: false, error: error.message });
            }
          }}><FaLockOpen aria-hidden="true" className="size-3" /> {state.busy ? "…" : "Rouvrir les ventes"}</button>
        )}
        <SessionProblem error={state.error} />
      </div>
    );
  }
  if (!canManage) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e6dced] bg-white px-4 py-3 text-sm text-[#514361]">
      <p>{bookingOpen ? "Les ventes sont ouvertes sur le site." : "Les réservations sont fermées sur le site, mais les ventes ne sont pas encore clôturées."}</p>
      <button type="button" className={buttonPrimary} onClick={onOpen}><FaLock aria-hidden="true" className="size-3" /> Clôturer les ventes</button>
    </div>
  );
}

/** Vérification des ventes finales, puis clôture : réservations fermées et budget sur l'effectif final. */
export default function SalesClosure({ url, onClose, onDone }) {
  const [check, setCheck] = useState(null);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchSessionResource(url, { signal: controller.signal }).then(setCheck).catch((problem) => {
      if (!controller.signal.aborted) setError(problem.message);
    });
    return () => controller.abort();
  }, [url]);

  if (!check) return error ? <SessionProblem error={error} /> : <Loader label="Vérification des ventes…" />;
  const { totals, dossiers, capacity, warnings } = check;
  const flagged = dossiers.filter((dossier) => dossier.issues.some((issue) => issue.level === "warning")).length + warnings.length;

  return (
    <Card>
      <h3 className="flex items-center gap-2 text-lg font-bold text-[#24173D]"><FaLock aria-hidden="true" className="size-4 text-[#9c2a59]" />Vérifier les ventes finales</h3>
      <p className="mt-1 text-sm text-[#6b5c7b]">À la clôture, les réservations de cette session ferment sur le site et le budget est recalculé sur l’effectif final ci-dessous. Vous pourrez rouvrir les ventes.</p>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Enfants validés", totals.children + (capacity ? " / " + capacity : "")],
          ["Dossiers validés", totals.dossiers],
          ["Séjour", euros(totals.stay)],
          ["Transport", euros(totals.transport)],
          ["Encaissé", euros(totals.paid)],
          ["Reste à encaisser", euros(totals.remaining)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-[#f8f4fa] px-3 py-2">
            <dt className="text-xs font-semibold text-[#6b5c7b]">{label}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-[#24173D]">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-[#6b5c7b]">Total vendu {euros(totals.total)}, dont {euros(totals.aids)} d’aides (CAF, structures).</p>

      <div className={"mt-4 flex items-start gap-2 rounded-xl px-4 py-3 text-sm " + (flagged ? "border border-[#f6dfa4] bg-[#fff8e6] text-[#855609]" : "border border-green-200 bg-green-50 text-green-900")}>
        {flagged ? <FaExclamationTriangle aria-hidden="true" className="mt-0.5 shrink-0" /> : <FaCheckCircle aria-hidden="true" className="mt-0.5 shrink-0" />}
        <div>
          <p className="font-bold">{flagged ? flagged + (flagged > 1 ? " points à vérifier" : " point à vérifier") : "Rien à signaler."}</p>
          {warnings.map((text) => <p key={text}>{text}</p>)}
        </div>
      </div>

      {dossiers.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-[#ece3f3]">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-[#f8f4fa] text-left text-xs font-bold text-[#584369]">
              <tr>
                <th scope="col" className="px-3 py-2">Dossier</th>
                <th scope="col" className="px-3 py-2">Statut</th>
                <th scope="col" className="px-3 py-2 text-right">Enfants</th>
                <th scope="col" className="px-3 py-2 text-right">Total</th>
                <th scope="col" className="px-3 py-2 text-right">Reçu</th>
                <th scope="col" className="px-3 py-2">À vérifier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece3f3]">
              {dossiers.map((dossier) => (
                <tr key={dossier.id} className="align-top">
                  <th scope="row" className="px-3 py-2 text-left font-bold">{dossier.number}</th>
                  <td className="px-3 py-2"><Badge tone={STATUS[dossier.status].tone}>{STATUS[dossier.status].label}</Badge></td>
                  <td className="px-3 py-2 text-right tabular-nums">{dossier.children}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dossier.priced ? euros(dossier.total) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{euros(dossier.paid)}</td>
                  <td className="px-3 py-2">
                    {dossier.issues.length ? (
                      <ul className="space-y-0.5">
                        {dossier.issues.map((issue) => (
                          <li key={issue.text} className={issue.level === "warning" ? "font-semibold text-[#855609]" : "text-[#6b5c7b]"}>{issue.text}</li>
                        ))}
                      </ul>
                    ) : <span className="text-green-800">OK</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <label className="mt-4 flex items-start gap-2 text-sm font-semibold text-[#24173D]">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        J’ai vérifié les ventes finales : {totals.children} {totals.children > 1 ? "enfants" : "enfant"} pour {euros(totals.total)}.
      </label>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonSecondary} onClick={onClose} disabled={busy}>Annuler</button>
        <button type="button" className={buttonPrimary} disabled={!confirmed || busy} onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await send(url, { action: "close", confirmed: true });
            onDone("Ventes clôturées : les réservations sont fermées sur le site et le budget suit l’effectif final.");
          } catch (problem) {
            setError(problem.message);
            setBusy(false);
          }
        }}>{busy ? "Clôture…" : "Clôturer et fermer les réservations"}</button>
      </div>
      <SessionProblem error={error} />
    </Card>
  );
}
