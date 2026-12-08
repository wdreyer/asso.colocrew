import { natureLabel, PAYMENT_METHODS, REPORT_STATUS } from "@/src/lib/expenseReports";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";

const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const day = (value) => (value ? new Date(value.length === 10 ? value + "T12:00:00" : value).toLocaleDateString("fr-FR") : "");

const ACTIONS = {
  created: "Création",
  submitted: "Envoi",
  direction_approved: "Accord de la direction",
  direction_rejected: "Correction demandée par la direction",
  approved: "Validation du siège",
  rejected: "Correction demandée par le siège",
  paid: "Remboursement",
};
export const historyLabel = (action) => ACTIONS[action] || action;

/** Fiche imprimable (ou enregistrable en PDF depuis la fenêtre d'impression) pour la comptabilité. */
export function printExpenseReport(report, bank) {
  const rows = report.lines.map((line) => `<tr><td>${day(line.date)}</td><td>${escape(natureLabel(line.nature))}</td><td>${escape(line.label)}</td><td class="n">${formatBudgetAmount(line.amountCents)}</td></tr>`).join("");
  const steps = report.history.filter((entry) => entry.action !== "created")
    .map((entry) => `<li>${day(entry.at)} · ${escape(historyLabel(entry.action))} · ${escape(entry.by)}${entry.note ? " — " + escape(entry.note) : ""}</li>`).join("");
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiche de frais · ${escape(report.memberName)}</title>
<style>body{font:13px/1.45 system-ui,sans-serif;color:#24173D;margin:32px}h1{font-size:22px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:18px 0}
th,td{border-bottom:1px solid #ddd;padding:7px 6px;text-align:left}th{background:#f6f1f8}.n{text-align:right;white-space:nowrap}.total td{font-weight:700;border-top:2px solid #24173D}
.meta{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin-top:14px}.meta dt{color:#6b5c7b}.sign{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:36px}
.sign div{border:1px solid #ccc;height:80px;padding:6px;font-size:11px;color:#6b5c7b}ul{padding-left:18px}</style></head><body>
<h1>Fiche de frais</h1><p>ColoCrew · ${escape(REPORT_STATUS[report.status]?.label || report.status)}</p>
<dl class="meta"><dt>Membre</dt><dd>${escape(report.memberName)}</dd>
<dt>Séjour</dt><dd>${escape(report.sessionLabel || "Hors séjour")}</dd>${report.title ? `<dt>Intitulé</dt><dd>${escape(report.title)}</dd>` : ""}
${bank?.set ? `<dt>Remboursement</dt><dd>${escape(bank.holder)} · ${escape(bank.iban || bank.ibanMasked)}${bank.bic ? " · " + escape(bank.bic) : ""}</dd>` : ""}
${report.paidDate ? `<dt>Remboursée le</dt><dd>${day(report.paidDate)} · ${escape(PAYMENT_METHODS[report.paidMethod] || "")}${report.paidReference ? " · " + escape(report.paidReference) : ""}</dd>` : ""}</dl>
<table><thead><tr><th>Date</th><th>Nature</th><th>Libellé</th><th class="n">Montant</th></tr></thead><tbody>${rows}
<tr class="total"><td colspan="3">Total (${report.lines.length} justificatif${report.lines.length > 1 ? "s" : ""})</td><td class="n">${formatBudgetAmount(report.totalCents)}</td></tr></tbody></table>
${steps ? `<h2 style="font-size:15px">Suivi</h2><ul>${steps}</ul>` : ""}
<div class="sign"><div>Signature du membre</div><div>Accord de la direction</div><div>Validation du siège</div></div>
<script>window.onload=()=>window.print()</script></body></html>`;
  const view = window.open("", "_blank");
  if (!view) return false;
  view.document.write(html);
  view.document.close();
  return true;
}
