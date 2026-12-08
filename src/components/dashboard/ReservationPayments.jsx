"use client";

import { useRef, useState } from "react";
import { useToast } from "@/src/contexts/ToastContext";
import { dashboardFetch } from "@/src/lib/dashboardFetch";
import { parisDayKey } from "@/src/lib/reservationCrm";
import {
  FAMILY_PAYMENT_METHODS, manualPaymentsTotal, paymentDateLabel, readManualPayments,
} from "@/src/lib/reservationPayments";

const fmt = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value) || 0);
const shortDate = (date) => paymentDateLabel(date).replace(/ \d{4}$/, "");

async function send(item, method, body) {
  const response = await dashboardFetch("/api/reservations/" + encodeURIComponent(item.id) + "/payments", {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || "Enregistrement impossible.");
  return data;
}

function PaymentRow({ entry, busy, onCancel }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const cancelled = Boolean(entry.cancelledAt);
  const details = [entry.reference && "réf. " + entry.reference, entry.note].filter(Boolean).join(" · ");
  return (
    <li className={"rp-pay-row" + (cancelled ? " is-cancelled" : "")}
      title={"Saisi par " + (entry.recordedBy || "l’équipe") + (cancelled ? " · annulé par " + entry.cancelledBy + " : " + entry.cancelReason : "")}>
      <div className="rp-pay-main">
        <span className="rp-pay-date">{shortDate(entry.date)}</span>
        <span className="rp-pay-what"><strong>{FAMILY_PAYMENT_METHODS[entry.method]}</strong>{details && <span> · {details}</span>}</span>
        <span className="rp-pay-amount">{fmt(entry.amount)}</span>
        {!cancelled && (
          <button type="button" className="rp-funder-remove" aria-label={"Annuler le paiement de " + fmt(entry.amount)}
            onClick={() => setAsking((open) => !open)} disabled={busy}>×</button>
        )}
      </div>
      {cancelled && <p className="rp-pay-cancel-note">Annulé : {entry.cancelReason}</p>}
      {!cancelled && asking && (
        <form className="rp-pay-cancel" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) onCancel(entry, reason.trim()); }}>
          <input className="dash-input" value={reason} maxLength={200} autoFocus placeholder="Motif de l’annulation (erreur, chèque rejeté…)"
            aria-label="Motif de l’annulation" onChange={(event) => setReason(event.target.value)} />
          <button type="submit" className="dash-btn dash-btn-danger" disabled={busy || !reason.trim()}>Annuler</button>
        </form>
      )}
    </li>
  );
}

/**
 * Ce que la famille a payé : paiements en ligne (ajoutés par Stripe) et paiements saisis ici.
 * Le cas courant tient en une ligne : montant, mode, Enregistrer. Date et référence sont repliées.
 */
export default function ReservationPayments({ item, onSave }) {
  const { showToast } = useToast();
  const payment = item.raw?.payment || {};
  const list = readManualPayments(payment);
  const paid = Number(item.alreadyPaid) || 0;
  const online = Math.max(Math.round((paid - manualPaymentsTotal(payment)) * 100) / 100, 0);
  const due = item.resteACharge ?? item.finalPrice ?? null;
  const remaining = due == null ? null : Math.max(Math.round((due - paid) * 100) / 100, 0);

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("transfer");
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(() => parisDayKey());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef(null);

  const apply = (result, manualPayments) => {
    onSave({
      ...item,
      alreadyPaid: result.alreadyPaid,
      remainingValue: result.remainingValue,
      paymentStatus: result.paymentStatus,
      raw: {
        ...item.raw,
        payment: { ...payment, alreadyPaid: result.alreadyPaid, remainingValue: result.remainingValue, paymentStatus: result.paymentStatus, manualPayments },
      },
    });
  };

  const add = async (event) => {
    event.preventDefault();
    if (busy) return;
    const fingerprint = [amount, method, date, reference, note].join("|");
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const result = await send(item, "POST", { id: attempt.current.id, amount, method, date, reference, note });
      const known = (payment.manualPayments || []).some((entry) => entry?.id === result.payment.id);
      apply(result, known ? payment.manualPayments : [...(payment.manualPayments || []), result.payment]);
      attempt.current = null;
      setAmount(""); setReference(""); setNote(""); setDate(parisDayKey()); setMore(false);
      showToast("Paiement de " + fmt(result.payment.amount) + " enregistré", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (entry, reason) => {
    setBusy(true);
    try {
      const result = await send(item, "PATCH", { action: "cancel", id: entry.id, reason });
      apply(result, (payment.manualPayments || []).map((stored) => (stored?.id === entry.id
        ? { ...stored, cancelledAt: Date.now(), cancelledBy: "vous", cancelReason: reason } : stored)));
      showToast("Paiement annulé", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rp-price-calc rp-pay" aria-labelledby="rp-pay-title">
      <div className="rp-pay-head">
        <h2 className="rp-price-calc-title" id="rp-pay-title">Paiements de la famille</h2>
        <p className="rp-pay-totals">
          Payé <strong className="is-paid">{fmt(paid)}</strong>
          {remaining != null && <> · Reste <strong className={remaining > 0 ? "is-due" : "is-paid"}>{fmt(remaining)}</strong></>}
        </p>
      </div>

      {(online > 0 || list.length > 0) && (
        <ul className="rp-pay-list">
          {[...list].reverse().map((entry) => <PaymentRow key={entry.id} entry={entry} busy={busy} onCancel={cancel} />)}
          {online > 0 && (
            <li className="rp-pay-row" title="Le détail de chaque paiement Stripe est dans l’historique.">
              <div className="rp-pay-main">
                <span className="rp-pay-date" />
                <span className="rp-pay-what"><strong>En ligne</strong> · automatique</span>
                <span className="rp-pay-amount">{fmt(online)}</span>
              </div>
            </li>
          )}
        </ul>
      )}

      <form className="rp-pay-form" onSubmit={add}>
        <div className="rp-pay-quick">
          <input className="dash-input" type="number" min="0.01" step="0.01" required value={amount} aria-label="Montant reçu en euros"
            placeholder="Montant €" onChange={(event) => setAmount(event.target.value)} />
          <select className="dash-input" value={method} aria-label="Mode de paiement" onChange={(event) => setMethod(event.target.value)}>
            {Object.entries(FAMILY_PAYMENT_METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button type="submit" className="dash-btn dash-btn-primary" disabled={busy || !amount}>{busy ? "…" : "Enregistrer"}</button>
        </div>
        {more ? (
          <div className="rp-pay-more">
            <input className="dash-input" type="date" required max={parisDayKey()} value={date} aria-label="Reçu le" onChange={(event) => setDate(event.target.value)} />
            <input className="dash-input" value={reference} maxLength={80} placeholder="Référence (n° de chèque…)" aria-label="Référence" onChange={(event) => setReference(event.target.value)} />
            <input className="dash-input" value={note} maxLength={200} placeholder="Commentaire" aria-label="Commentaire" onChange={(event) => setNote(event.target.value)} />
          </div>
        ) : (
          <p className="rp-pay-hint">
            Reçu aujourd’hui ·{" "}
            <button type="button" className="rp-link-btn" onClick={() => setMore(true)}>autre date, référence…</button>
            {!!remaining && !amount && <> · <button type="button" className="rp-link-btn" onClick={() => setAmount(String(remaining))}>tout le reste</button></>}
          </p>
        )}
      </form>
    </section>
  );
}
