"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaChevronRight, FaPlus } from "react-icons/fa";
import { buttonPrimary, buttonSecondary, Card, EmptyState, inputClass, labelClass, Loader, Notice, PageHeader, SectionTitle } from "@/src/components/espace/ui";
import { SessionProblem, shortDate, useSessionResource } from "@/src/components/session/SessionOperationsUi";
import { EXPENSE_REPORTS_PATH, formatIban, isValidIban } from "@/src/lib/expenseReports";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";
import { ReportStatus } from "./ExpenseReportView";

const API = "/api/frais?espace=equipe";
const NO_STAY = "__hors_sejour__";

function ReportRow({ report, showMember }) {
  return (
    <li>
      <Link href={EXPENSE_REPORTS_PATH + "/" + report.id} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-[#fbf6fb]">
        <div className="min-w-0 grow">
          <p className="truncate font-bold">{showMember ? report.memberName + " · " : ""}{report.title || report.sessionLabel}</p>
          <p className="truncate text-xs text-[#6b5c7b]">
            {report.title && report.sessionLabel ? report.sessionLabel + " · " : !report.sessionId ? "Hors séjour · " : ""}
            {report.lines.length} {report.lines.length > 1 ? "dépenses" : "dépense"}{report.submittedAt ? " · envoyée le " + shortDate(report.submittedAt) : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold tabular-nums">{formatBudgetAmount(report.totalCents)}</p>
          <ReportStatus status={report.status} />
        </div>
        <FaChevronRight aria-hidden="true" className="shrink-0 text-[#b9a8c7]" />
      </Link>
    </li>
  );
}

function NewReport({ sessions }) {
  const router = useRouter();
  const [choice, setChoice] = useState(sessions[0]?.id || NO_STAY);
  const [state, setState] = useState({ busy: false, error: "" });
  const outside = choice === NO_STAY;
  return (
    <Card>
      <SectionTitle>Nouvelle fiche de frais</SectionTitle>
      <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" onSubmit={async (event) => {
        event.preventDefault();
        const id = crypto.randomUUID();
        setState({ busy: true, error: "" });
        try {
          await fetchSessionResource(API, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, sessionId: outside ? "" : choice, title: new FormData(event.currentTarget).get("title") || "" }),
          });
          router.push(EXPENSE_REPORTS_PATH + "/" + id);
        } catch (error) {
          setState({ busy: false, error: error.message });
        }
      }}>
        <label className="min-w-0">
          <span className={labelClass}>Pour quel séjour ?</span>
          <select value={choice} onChange={(event) => setChoice(event.target.value)} className={inputClass}>
            {sessions.map((session) => <option key={session.id} value={session.id}>{session.label}</option>)}
            <option value={NO_STAY}>Hors séjour (convoyage, préparation…)</option>
          </select>
        </label>
        <label className="min-w-0">
          <span className={labelClass}>Intitulé{outside ? "" : " (facultatif)"}</span>
          <input name="title" maxLength={100} required={outside} placeholder={outside ? "Ex. Convoyage Paris du 4 juillet" : "Ex. Courses semaine 1"} className={inputClass} />
        </label>
        <button type="submit" disabled={state.busy} className={buttonPrimary}><FaPlus aria-hidden="true" className="size-3" /> {state.busy ? "Création…" : "Créer"}</button>
      </form>
      <SessionProblem error={state.error} />
    </Card>
  );
}

function BankCard({ bank, onSaved }) {
  const [editing, setEditing] = useState(!bank.set);
  const [iban, setIban] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });
  const ibanError = iban.replace(/\s/g, "").length >= 15 && !isValidIban(iban);
  return (
    <Card>
      <div id="rib" className="scroll-mt-32">
        <SectionTitle action={bank.set && !editing ? <button type="button" className="text-sm font-bold text-[#B8336A]" onClick={() => setEditing(true)}>Modifier</button> : null}>
          Mes coordonnées bancaires
        </SectionTitle>
      </div>
      {!editing ? (
        <p className="text-sm"><strong>{bank.holder}</strong> · <span className="font-mono">{bank.ibanMasked}</span>{bank.bic ? " · " + bank.bic : ""}</p>
      ) : (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setState({ busy: true, error: "" });
          try {
            await fetchSessionResource("/api/frais/rib?espace=equipe", {
              method: "PUT", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ holder: data.get("holder"), iban: data.get("iban"), bic: data.get("bic") }),
            });
            setState({ busy: false, error: "" });
            setEditing(false);
            onSaved();
          } catch (error) {
            setState({ busy: false, error: error.message });
          }
        }}>
          <p className="text-sm text-[#6b5c7b] sm:col-span-2">Pour être remboursé·e par virement. Seul le siège peut lire votre IBAN complet.</p>
          <label><span className={labelClass}>Titulaire du compte</span><input name="holder" required maxLength={80} defaultValue={bank.holder || ""} autoComplete="name" className={inputClass} /></label>
          <label><span className={labelClass}>BIC (facultatif)</span><input name="bic" maxLength={11} defaultValue={bank.bic || ""} className={inputClass + " font-mono uppercase"} /></label>
          <label className="sm:col-span-2">
            <span className={labelClass}>IBAN</span>
            <input name="iban" required value={iban} onChange={(event) => setIban(formatIban(event.target.value))} placeholder="FR76 …" autoComplete="off"
              aria-invalid={ibanError} className={inputClass + " font-mono uppercase" + (ibanError ? " !border-red-400" : "")} />
            {ibanError && <span className="mt-1 block text-xs font-semibold text-red-700">Cet IBAN ne semble pas valide.</span>}
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={state.busy} className={buttonPrimary}>{state.busy ? "Enregistrement…" : "Enregistrer"}</button>
            {bank.set && <button type="button" className={buttonSecondary} onClick={() => setEditing(false)}>Annuler</button>}
          </div>
          <div className="sm:col-span-2"><SessionProblem error={state.error} /></div>
        </form>
      )}
    </Card>
  );
}

export default function TeamExpenseReports() {
  const { data, error, refresh } = useSessionResource(API);
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement de vos frais…" />;
  const toApprove = data.teamReports.filter((report) => report.status === "submitted");
  const otherTeam = data.teamReports.filter((report) => report.status !== "submitted");
  const waitingCents = data.reports.filter((report) => ["submitted", "direction_approved", "approved"].includes(report.status))
    .reduce((sum, report) => sum + report.totalCents, 0);

  return (
    <>
      <PageHeader eyebrow="Remboursements" title="Mes frais">
        Vous avancez des frais pour un séjour ? Ajoutez vos tickets ici : la direction donne son accord, puis le siège vous rembourse.
      </PageHeader>
      <div className="space-y-4">
        <SessionProblem error={error} retry={refresh} />
        {!data.bank.set && <Notice tone="warning">Ajoutez votre RIB plus bas pour pouvoir être remboursé·e.</Notice>}

        {toApprove.length > 0 && (
          <Card className="border-[#f6dfa4] bg-[#fffaf0]">
            <SectionTitle>À valider en tant que direction · {toApprove.length}</SectionTitle>
            <ul className="divide-y divide-[#f2e6c8]">{toApprove.map((report) => <ReportRow key={report.id} report={report} showMember />)}</ul>
          </Card>
        )}

        <NewReport sessions={data.sessions} />

        <Card>
          <SectionTitle action={waitingCents > 0 ? <span className="text-sm text-[#6b5c7b]">En attente : <strong className="text-[#24173D]">{formatBudgetAmount(waitingCents)}</strong></span> : null}>
            Mes fiches
          </SectionTitle>
          {data.reports.length ? <ul className="divide-y divide-[#eee6f3]">{data.reports.map((report) => <ReportRow key={report.id} report={report} />)}</ul>
            : <EmptyState title="Aucune fiche de frais">Créez une fiche dès votre premier ticket.</EmptyState>}
        </Card>

        <BankCard key={String(data.bank.set) + data.bank.ibanMasked} bank={data.bank} onSaved={refresh} />

        {otherTeam.length > 0 && (
          <details className="rounded-2xl border border-[#ece3f3] bg-white px-4 py-3">
            <summary className="cursor-pointer font-bold">Fiches de l’équipe sur mes séjours · {otherTeam.length}</summary>
            <ul className="mt-2 divide-y divide-[#eee6f3]">{otherTeam.map((report) => <ReportRow key={report.id} report={report} showMember />)}</ul>
          </details>
        )}
      </div>
    </>
  );
}
