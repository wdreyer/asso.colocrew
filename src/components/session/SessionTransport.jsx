"use client";

import { FaBus, FaMapMarkerAlt } from "react-icons/fa";
import { Badge, Card, Loader } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";
import { SessionProblem, shortDate, useSessionResource } from "./SessionOperationsUi";

const money = "whitespace-nowrap tabular-nums";
const th = "px-3 py-2 text-left text-xs font-semibold text-[#6b5c7b]";
const td = "px-3 py-2 align-top";

function Stat({ label, value, tone = "", detail }) {
  return (
    <div className="rounded-2xl border border-[#ece3f3] bg-white p-4">
      <p className="text-xs font-semibold text-[#6b5c7b]">{label}</p>
      <p className={"mt-1 text-2xl font-bold " + money + " " + tone}>{value}</p>
      {detail && <p className="mt-1 text-xs text-[#6b5c7b]">{detail}</p>}
    </div>
  );
}

function Cities({ byCity, childCount }) {
  return (
    <Card className="!p-0">
      <h3 className="flex items-center gap-2 px-4 py-3 text-base font-bold sm:px-5"><FaMapMarkerAlt aria-hidden="true" className="text-[#9c2a59]" />Enfants par ville</h3>
      {!byCity.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun enfant validé pour l’instant.</p> : (
        <div className="overflow-x-auto border-t border-[#eee6f3]">
          <table className="w-full min-w-[22rem] text-sm">
            <thead className="bg-[#f8f4fa]"><tr><th scope="col" className={th + " sm:pl-5"}>Ville</th><th scope="col" className={th + " text-right"}>Aller</th><th scope="col" className={th + " text-right"}>Retour</th></tr></thead>
            <tbody className="divide-y divide-[#eee6f3]">
              {byCity.map((row) => (
                <tr key={row.city}>
                  <th scope="row" className={td + " text-left font-bold sm:pl-5"}>{row.city}</th>
                  <td className={td + " text-right " + money}>{row.outbound || "—"}</td>
                  <td className={td + " text-right " + money}>{row.return || "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-[#e6dced] bg-[#f8f4fa] font-bold">
              <tr><th scope="row" className={td + " text-left sm:pl-5"}>Total</th><td className={td + " text-right " + money}>{childCount}</td><td className={td + " text-right " + money}>{childCount}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

/**
 * Transport de la session. Le siège voit l'argent (vendu, reçu, dépensé, bénéfice) et la ville de
 * chaque enfant ; la direction ne voit que le nombre d'enfants par ville.
 */
export default function SessionTransport({ url }) {
  const { data, error, refresh } = useSessionResource(url, 60000);
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement du transport…" />;
  if (data.scope !== "office") return <Cities byCity={data.byCity} childCount={data.childCount} />;

  const { money: totals, children, tickets, budgetExpenses } = data;
  const profit = totals.resultCents >= 0;
  return (
    <div className="min-w-0 space-y-4 text-[#24173D]">
      <SessionProblem error={error} retry={refresh} />
      <header className="flex items-center gap-2 rounded-2xl bg-[#301c46] px-4 py-4 text-white sm:px-5">
        <FaBus aria-hidden="true" className="size-4 text-[#efbfd7]" />
        <h2 className="text-xl font-bold">Transport du séjour</h2>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Vendu aux familles" value={formatBudgetAmount(totals.soldCents)} detail={data.childCount + " enfants validés"} />
        <Stat label="Reçu" value={formatBudgetAmount(totals.receivedCents)} tone="text-[#15803d]" detail="Part transport des paiements reçus, au prorata de chaque dossier" />
        <Stat label="Dépensé" value={formatBudgetAmount(totals.spentCents)}
          detail={"Billets " + formatBudgetAmount(totals.ticketsCents) + " · budget " + formatBudgetAmount(totals.budgetCents) + (totals.pendingTicketsCents ? " · billets non payés " + formatBudgetAmount(totals.pendingTicketsCents) : "")} />
        <Stat label={profit ? "Bénéfice (reçu − dépensé)" : "Perte (reçu − dépensé)"} value={formatBudgetAmount(totals.resultCents)} tone={profit ? "text-[#15803d]" : "text-red-700"}
          detail={"Une fois tout encaissé et payé : " + formatBudgetAmount(totals.expectedResultCents)} />
      </div>

      <Cities byCity={data.byCity} childCount={data.childCount} />

      <Card className="!p-0">
        <h3 className="px-4 py-3 text-base font-bold sm:px-5">Ville de départ et de retour de chaque enfant</h3>
        {!children.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun enfant validé pour l’instant.</p> : (
          <div className="overflow-x-auto border-t border-[#eee6f3]">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="bg-[#f8f4fa]"><tr>
                <th scope="col" className={th + " sm:pl-5"}>Enfant</th><th scope="col" className={th}>Dossier</th><th scope="col" className={th}>Départ</th>
                <th scope="col" className={th}>Retour</th><th scope="col" className={th + " text-right"}>Transport</th>
              </tr></thead>
              <tbody className="divide-y divide-[#eee6f3]">
                {children.map((child) => (
                  <tr key={child.id}>
                    <th scope="row" className={td + " text-left font-bold sm:pl-5"}>{child.name}</th>
                    <td className={td + " text-[#6b5c7b]"}>{child.file}</td>
                    <td className={td}>{child.departure}</td>
                    <td className={td}>{child.back}</td>
                    <td className={td + " text-right " + money}>{formatBudgetAmount(child.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="!p-0">
        <h3 className="px-4 py-3 text-base font-bold sm:px-5">Dépenses de transport</h3>
        {!tickets.length && !budgetExpenses.length ? (
          <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun billet dans les convoyages et aucune dépense sur les postes « Transport » du budget.</p>
        ) : (
          <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm sm:px-5">
                <span className="min-w-0">
                  <strong>{ticket.label}</strong>
                  <span className="block text-xs text-[#6b5c7b]">
                    {ticket.direction === "aller" ? "Aller" : "Retour"}{ticket.date && " · " + shortDate(ticket.date)}
                    {ticket.share < 1 && " · part de la session " + Math.round(ticket.share * 100) + " % de " + formatBudgetAmount(ticket.priceCents)}
                  </span>
                </span>
                <span className="flex items-center gap-2">{!ticket.purchased && <Badge tone="warning">Non payé</Badge>}<strong className={money}>{formatBudgetAmount(ticket.shareCents)}</strong></span>
              </li>
            ))}
            {budgetExpenses.map((expense) => (
              <li key={expense.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm sm:px-5">
                <span className="min-w-0">
                  <strong>{expense.label}</strong>
                  <span className="block text-xs text-[#6b5c7b]">Budget · {expense.post}{expense.date && " · " + shortDate(expense.date)}{expense.spentBy && " · " + expense.spentBy}</span>
                </span>
                <strong className={money}>{formatBudgetAmount(expense.amountCents)}</strong>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
