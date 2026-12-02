
import { Card } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";

const showAmount = (value) => value === null ? "—" : formatBudgetAmount(value);

export default function BudgetProjection({ projection }) {
  const { confirmed, model } = projection;
  const usingPlan = confirmed === 0 && model?.plannedChildren > 0;
  const perPlannedChild = (cents) => Math.round(cents / model.plannedChildren);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#24173D]">Prévisionnel de Production</h2>
          {model && <p className="mt-1 text-sm text-[#6b5c7b]">{model.name} · {model.plannedChildren} enfants prévus dans le modèle</p>}
        </div>
        <p className="rounded-lg bg-[#f7eff6] px-3 py-2 text-sm font-bold text-[#603156]">{confirmed} {confirmed === 1 ? "enfant confirmé" : "enfants confirmés"}</p>
      </div>
      {model ? (
        <div className="mt-4">
          <div className="grid gap-3 border-b border-[#ece3f3] pb-3 text-sm sm:grid-cols-2">
            <p className="text-[#6b5c7b]">{usingPlan ? "Total pour l’effectif prévu" : "Total au remplissage actuel"} <strong className="block text-lg text-[#24173D]">{formatBudgetAmount(usingPlan ? model.plannedTotalCents : model.totalCents)}</strong></p>
            <p className="text-[#6b5c7b]">Coût moyen par enfant <strong className="block text-lg text-[#24173D]">{showAmount(usingPlan ? perPlannedChild(model.plannedTotalCents) : model.perChildCents)}</strong></p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[22rem] text-left text-sm">
              <thead className="text-[#6b5c7b]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Dépense</th>
                  <th scope="col" className="py-2 text-right">Total</th>
                  <th scope="col" className="py-2 pl-3 text-right">Par enfant</th>
                </tr>
              </thead>
              <tbody>
                {model.lines.map((line) => (
                  <tr key={line.key} className="border-t border-[#ece3f3]">
                    <th scope="row" className="py-2 pr-3 align-top font-semibold">
                      {line.label}<span className="block text-xs font-normal text-[#6b5c7b]">{usingPlan ? line.plannedFormula : line.formula}</span>
                    </th>
                    <td className="py-2 text-right align-top whitespace-nowrap tabular-nums">{formatBudgetAmount(usingPlan ? line.plannedCents : line.totalCents)}</td>
                    <td className="py-2 pl-3 text-right align-top whitespace-nowrap font-bold tabular-nums">{showAmount(usingPlan ? perPlannedChild(line.plannedCents) : line.perChildCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {usingPlan && <p className="mt-2 text-sm text-[#6b5c7b]">Avant la première inscription confirmée, les coûts s’appuient sur l’effectif prévu.</p>}
        </div>
      ) : <p className="mt-3 text-sm text-[#6b5c7b]">Publiez cette date depuis un modèle de Production pour afficher le détail de ses dépenses.</p>}
    </Card>
  );
}
