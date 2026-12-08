"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FaCheck, FaCopy, FaPaperclip, FaPrint, FaTrashAlt } from "react-icons/fa";
import { Badge, buttonPrimary, buttonSecondary, Card, inputClass, Loader, Notice } from "@/src/components/espace/ui";
import { ReviewActions, SessionProblem, shortDate, useSessionResource, validateSessionFile } from "@/src/components/session/SessionOperationsUi";
import {
  EDITABLE_REPORT, EXPENSE_NATURES, formatIban, natureLabel, OFFICE_REVIEWABLE, PAYMENT_METHODS, REPORT_STATUS,
} from "@/src/lib/expenseReports";
import { formatBudgetAmount, SESSION_FILE_ACCEPT } from "@/src/lib/sessionOperations";
import { downloadSessionResource, fetchSessionResource, updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { historyLabel, printExpenseReport } from "./printExpenseReport";

const field = inputClass + " !px-3 !py-2 !text-sm";
const caption = "mb-1 block text-xs font-bold text-[#584369]";
const small = "inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-[#942957] hover:bg-[#f8edf4] disabled:opacity-50";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const normalize = (value) => String(value || "").trim().toLocaleLowerCase("fr");

export function ReportStatus({ status }) {
  const meta = REPORT_STATUS[status];
  return meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null;
}

function ReceiptButton({ url, line }) {
  const [state, setState] = useState({ busy: false, error: "" });
  return (
    <button type="button" className={small} disabled={state.busy} title={state.error || line.fileName} aria-label={"Justificatif de " + line.label}
      onClick={async () => {
        setState({ busy: true, error: "" });
        try {
          await downloadSessionResource(url + "&justificatif=" + line.id, line.fileName);
          setState({ busy: false, error: "" });
        } catch (error) {
          setState({ busy: false, error: error.message });
        }
      }}>
      <FaPaperclip aria-hidden="true" className={state.error ? "text-red-700" : ""} />{state.busy ? "…" : "Justif."}
    </button>
  );
}

/** Ajout d'une dépense : reste ouvert, la date et la nature restent choisies pour enchaîner les tickets. */
function LineForm({ url, onAdded }) {
  const form = useRef(null);
  const amountInput = useRef(null);
  const operationId = useRef("");
  const [fileKey, setFileKey] = useState(0);
  const [state, setState] = useState({ busy: false, error: "", done: "" });

  async function save(event) {
    event.preventDefault();
    if (state.busy) return;
    const data = new FormData(event.currentTarget);
    setState({ busy: true, error: "", done: "" });
    try {
      validateSessionFile(data.get("file"));
      operationId.current ||= crypto.randomUUID();
      data.set("lineId", operationId.current);
      await fetchSessionResource(url, { method: "POST", body: data });
      operationId.current = "";
      const amount = String(data.get("amount"));
      for (const name of ["amount", "label"]) {
        const input = form.current?.elements.namedItem(name);
        if (input) input.value = "";
      }
      setFileKey((key) => key + 1);
      setState({ busy: false, error: "", done: amount.replace(".", ",") + " € ajoutés." });
      amountInput.current?.focus();
      onAdded();
    } catch (error) {
      setState({ busy: false, error: error.message, done: "" });
    }
  }

  return (
    <form ref={form} onSubmit={save} onChange={() => { operationId.current = ""; }} aria-label="Ajouter une dépense"
      className="rounded-2xl border-2 border-[#efd3e2] bg-[#fdf8fb] p-4">
      <h3 className="mb-3 text-base font-bold">Ajouter une dépense</h3>
      <fieldset disabled={state.busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0">
          <span className={caption}>Nature</span>
          <select name="nature" defaultValue="food" className={field}>
            {EXPENSE_NATURES.map((nature) => <option key={nature.key} value={nature.key}>{nature.label}</option>)}
          </select>
        </label>
        <label className="min-w-0">
          <span className={caption}>Montant TTC (€)</span>
          <input ref={amountInput} name="amount" required inputMode="decimal" maxLength={9} placeholder="0,00" autoComplete="off" className={field + " font-bold tabular-nums"} />
        </label>
        <label className="min-w-0">
          <span className={caption}>Libellé</span>
          <input name="label" maxLength={140} placeholder="Ex. Courses Intermarché" autoComplete="off" className={field} />
        </label>
        <label className="min-w-0">
          <span className={caption}>Date du ticket</span>
          <input name="date" type="date" required defaultValue={today()} max={today()} className={field} />
        </label>
        <label className="min-w-0 sm:col-span-2">
          <span className={caption + " flex items-center gap-1"}><FaPaperclip aria-hidden="true" /> Justificatif (photo du ticket ou PDF)</span>
          <input key={fileKey} name="file" type="file" required accept={SESSION_FILE_ACCEPT}
            className={field + " !py-1.5 file:mr-2 file:rounded-lg file:border-0 file:bg-[#f3e6ef] file:px-2 file:py-1 file:font-semibold file:text-[#942957]"} />
        </label>
      </fieldset>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Ajouter la dépense"}</button>
        <p aria-live="polite" className="text-sm font-semibold text-green-800">{state.done && <><FaCheck aria-hidden="true" className="mr-1 inline" />{state.done}</>}</p>
      </div>
      <SessionProblem error={state.error} />
    </form>
  );
}

function Lines({ report, url, role, posts, picks, setPick, onChange }) {
  const editable = role === "owner" && EDITABLE_REPORT.has(report.status);
  const choosing = role === "office" && OFFICE_REVIEWABLE.has(report.status) && report.sessionId && posts.length > 0;
  const postLabel = new Map(posts.map((post) => [post.id, post.label]));
  const [error, setError] = useState("");
  if (!report.lines.length) return <p className="text-sm text-[#6b5c7b]">Aucune dépense pour l’instant.</p>;
  return (
    <>
      <ul className="divide-y divide-[#eee6f3]">
        {report.lines.map((line) => (
          <li key={line.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{line.label}</p>
              <p className="text-xs text-[#6b5c7b]">{shortDate(line.date)} · {natureLabel(line.nature)}{line.postId && postLabel.get(line.postId) ? " · imputée sur « " + postLabel.get(line.postId) + " »" : ""}</p>
            </div>
            <p className="text-right text-sm font-bold tabular-nums">{formatBudgetAmount(line.amountCents)}</p>
            <div className="col-span-2 flex flex-wrap items-center justify-end gap-1">
              {choosing && (
                <label className="mr-auto min-w-0">
                  <span className="sr-only">Poste du budget pour {line.label}</span>
                  <select value={picks[line.id] ?? ""} onChange={(event) => setPick(line.id, event.target.value)} className={field + " !w-auto max-w-64 !py-1"}>
                    <option value="">Ne pas imputer au budget</option>
                    {posts.map((post) => <option key={post.id} value={post.id}>{post.label} · {post.payer === "office" ? "Siège" : "Direction"}</option>)}
                  </select>
                </label>
              )}
              {line.hasReceipt && <ReceiptButton url={url} line={line} />}
              {editable && (
                <button type="button" className={small + " !text-[#6b5c7b] hover:!bg-red-50 hover:!text-red-700"} aria-label={"Retirer " + line.label} onClick={async () => {
                  setError("");
                  try {
                    await updateSessionResource(url, { action: "removeLine", lineId: line.id });
                    onChange();
                  } catch (problem) {
                    setError(problem.message);
                  }
                }}><FaTrashAlt aria-hidden="true" /> Retirer</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <SessionProblem error={error} />
    </>
  );
}

function Bank({ bank }) {
  const [copied, setCopied] = useState(false);
  if (!bank?.set) return <Notice tone="warning">RIB non renseigné : demandez au membre de l’ajouter dans son espace équipe (rubrique Frais).</Notice>;
  return (
    <dl className="grid gap-1 rounded-xl bg-[#f8f4fa] p-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
      <dt className="text-[#6b5c7b]">Titulaire</dt><dd className="font-semibold">{bank.holder}</dd>
      <dt className="text-[#6b5c7b]">IBAN</dt>
      <dd className="flex flex-wrap items-center gap-2 font-mono font-semibold">{formatIban(bank.iban)}
        <button type="button" className={small} onClick={async () => {
          await navigator.clipboard?.writeText(bank.iban);
          setCopied(true);
        }}><FaCopy aria-hidden="true" />{copied ? "Copié" : "Copier"}</button>
      </dd>
      {bank.bic && <><dt className="text-[#6b5c7b]">BIC</dt><dd className="font-mono font-semibold">{bank.bic}</dd></>}
    </dl>
  );
}

function PaymentForm({ url, onDone }) {
  const [state, setState] = useState({ busy: false, error: "" });
  return (
    <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1fr)_auto] sm:items-end" onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setState({ busy: true, error: "" });
      try {
        await updateSessionResource(url, { action: "markPaid", method: data.get("method"), date: data.get("date"), reference: data.get("reference") });
        onDone("Remboursement enregistré.");
      } catch (error) {
        setState({ busy: false, error: error.message });
      }
    }}>
      <label><span className={caption}>Moyen</span>
        <select name="method" defaultValue="transfer" className={field}>{Object.entries(PAYMENT_METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      </label>
      <label><span className={caption}>Date</span><input name="date" type="date" defaultValue={today()} required className={field} /></label>
      <label><span className={caption}>Référence (facultatif)</span><input name="reference" maxLength={80} placeholder="Libellé du virement" className={field} /></label>
      <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "…" : "Marquer remboursée"}</button>
      <div className="sm:col-span-4"><SessionProblem error={state.error} /></div>
    </form>
  );
}

/**
 * Une fiche de frais, quelle que soit la personne qui l'ouvre : le membre la remplit et l'envoie,
 * la direction donne son accord, le siège impute, valide et rembourse. Le rôle vient du serveur.
 */
export default function ExpenseReportView({ url, onChanged, onDeleted, backHref }) {
  const { data, error, refresh } = useSessionResource(url);
  const [notice, setNotice] = useState("");
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const report = data?.report;
  const posts = data?.posts || [];

  // Poste proposé par défaut : celui du budget qui porte le nom suggéré par la nature de la dépense.
  useEffect(() => {
    const options = data?.posts || [];
    if (!data?.report || !options.length) return;
    setPicks((previous) => Object.fromEntries(data.report.lines.map((line) => {
      if (line.id in previous) return [line.id, previous[line.id]];
      const wanted = normalize(EXPENSE_NATURES.find((nature) => nature.key === line.nature)?.post);
      return [line.id, options.find((post) => wanted && normalize(post.label) === wanted)?.id || ""];
    })));
  }, [data]);

  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement de la fiche…" />;
  const { role } = data;
  const editable = role === "owner" && EDITABLE_REPORT.has(report.status);
  const meta = REPORT_STATUS[report.status];
  const lastNote = [...report.history].reverse().find((entry) => entry.note && /rejected/.test(entry.action));
  const changed = (text) => {
    setNotice(text);
    setActionError("");
    refresh();
    onChanged?.();
  };
  const run = async (body, text) => {
    setBusy(true);
    setActionError("");
    try {
      await updateSessionResource(url, body);
      changed(text);
    } catch (problem) {
      setActionError(problem.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-w-0 space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {role !== "owner" && <p className="text-sm font-bold text-[#9c2a59]">{report.memberName}</p>}
            <h2 className="break-words text-xl font-bold">{report.title || report.sessionLabel || "Fiche de frais"}</h2>
            <p className="text-sm text-[#6b5c7b]">{report.title && report.sessionLabel ? report.sessionLabel : !report.sessionId ? "Hors séjour" : ""}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-2xl font-bold tabular-nums">{formatBudgetAmount(report.totalCents)}</p>
            <p className="text-xs text-[#6b5c7b]">{report.lines.length} {report.lines.length > 1 ? "dépenses" : "dépense"}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ReportStatus status={report.status} />
          <span className="text-sm text-[#6b5c7b]">{meta?.hint}</span>
        </div>
        {report.status === "rejected" && lastNote && <div className="mt-3"><Notice tone="danger">À corriger : {lastNote.note} <span className="text-xs">({lastNote.by})</span></Notice></div>}
        {report.status === "paid" && <p className="mt-3 text-sm text-green-800">Remboursée le {shortDate(report.paidDate)} · {PAYMENT_METHODS[report.paidMethod]}{report.paidReference ? " · " + report.paidReference : ""}</p>}
      </Card>

      {notice && <p role="status" className="rounded-xl bg-green-50 px-4 py-2.5 text-sm font-semibold text-green-800">{notice}</p>}
      {editable && <LineForm url={url} onAdded={() => { setNotice(""); refresh(); }} />}

      <Card>
        <h3 className="mb-1 text-base font-bold">Dépenses</h3>
        {role === "office" && OFFICE_REVIEWABLE.has(report.status) && report.sessionId && (
          <p className="mb-2 text-xs text-[#6b5c7b]">{posts.length ? "Choisissez le poste du budget du séjour où compter chaque dépense : elle y sera enregistrée comme validée, au nom de " + report.memberName + "." : "Le budget de ce séjour n’a pas encore de postes : les dépenses ne seront pas imputées."}</p>
        )}
        <Lines report={report} url={url} role={role} posts={posts} picks={picks} setPick={(id, value) => setPicks((previous) => ({ ...previous, [id]: value }))} onChange={() => changed("Dépense retirée.")} />
      </Card>

      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonPrimary} disabled={busy || !report.lines.length}
            onClick={() => run({ action: "submit" }, "Fiche envoyée.")}>{report.status === "rejected" ? "Renvoyer la fiche" : "Envoyer la fiche"}</button>
          <button type="button" className={buttonSecondary} disabled={busy} onClick={async () => {
            if (!window.confirm("Supprimer cette fiche et ses justificatifs ?")) return;
            setBusy(true);
            try {
              await fetchSessionResource(url, { method: "DELETE" });
              onDeleted?.();
            } catch (problem) {
              setActionError(problem.message);
              setBusy(false);
            }
          }}>Supprimer la fiche</button>
          {!report.lines.length && <span className="text-sm text-[#6b5c7b]">Ajoutez au moins une dépense pour envoyer la fiche.</span>}
        </div>
      )}

      {role === "director" && report.status === "submitted" && (
        <Card>
          <h3 className="mb-2 text-base font-bold">Accord de la direction</h3>
          <p className="mb-3 text-sm text-[#6b5c7b]">Vérifiez que ces dépenses ont bien été engagées pour le séjour avec votre accord.</p>
          <ReviewActions id={"direction-" + report.id} acceptLabel="Donner mon accord" rejectLabel="Demander une correction"
            onReview={(accepted, note) => updateSessionResource(url, { action: accepted ? "directionApprove" : "directionReject", note })
              .then(() => changed(accepted ? "Accord donné : la fiche part au siège." : "Correction demandée."))} />
        </Card>
      )}

      {role === "office" && OFFICE_REVIEWABLE.has(report.status) && (
        <Card>
          <h3 className="mb-2 text-base font-bold">Validation du siège</h3>
          {report.status === "submitted" && <p className="mb-3 text-sm text-[#855609]">La direction n’a pas encore donné son accord. Vous pouvez valider quand même.</p>}
          <ReviewActions id={"siege-" + report.id} acceptLabel="Valider la fiche" rejectLabel="Demander une correction"
            onReview={(accepted, note) => updateSessionResource(url, accepted ? { action: "approve", posts: picks } : { action: "reject", note })
              .then(() => changed(accepted ? "Fiche validée : à rembourser." : "Correction demandée."))} />
        </Card>
      )}

      {role === "office" && ["approved", "paid"].includes(report.status) && (
        <Card>
          <h3 className="mb-2 text-base font-bold">Remboursement</h3>
          <Bank bank={data.bank} />
          {report.status === "approved" && <div className="mt-3"><PaymentForm url={url} onDone={changed} /></div>}
        </Card>
      )}

      <SessionProblem error={actionError} />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonSecondary} onClick={() => printExpenseReport(report, data.bank)}><FaPrint aria-hidden="true" /> Imprimer ou PDF</button>
        {backHref && <Link href={backHref} className={buttonSecondary}>Toutes les fiches</Link>}
      </div>

      {report.history.length > 1 && (
        <details className="rounded-2xl border border-[#ece3f3] bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold">Historique</summary>
          <ol className="mt-2 space-y-1 text-sm">
            {[...report.history].reverse().map((entry, index) => (
              <li key={index}><span className="text-[#6b5c7b]">{shortDate(entry.at)}</span> · {historyLabel(entry.action)} · {entry.by}{entry.note ? " — " + entry.note : ""}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

