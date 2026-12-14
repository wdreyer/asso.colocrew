
import { Card } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";

const showAmount = (value) => value === null ? "—" : formatBudgetAmount(value);
const countLabel = (count, singular, plural = singular + "s") => count + " " + (count === 1 ? singular : plural);

export default function BudgetProjection({ projection }) {
  const { confirmed, assignedAdults, people, model } = projection;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#24173D]">Budget selon l’effectif actuel</h2>
          {model && <p className="mt-1 text-sm text-[#6b5c7b]">{model.name}</p>}
        </div>
        <p className="flex flex-wrap gap-x-2 gap-y-1 rounded-lg bg-[#f7eff6] px-3 py-2 text-sm font-bold text-[#603156]">
          <span>{countLabel(confirmed, "enfant confirmé", "enfants confirmés")}</span>
          <span aria-hidden="true">+</span>
          {model?.staffFromPlan ? <span>{countLabel(model.currentStaff, "adulte")} selon le taux d’encadrement du plan (aucun adulte affecté)</span> : <>
            <span>{countLabel(assignedAdults, "adulte affecté", "adultes affectés")}</span>
            <span aria-hidden="true">=</span>
            <span>{countLabel(people, "personne")}</span>
          </>}
        </p>
      </div>
      {model ? (
        <div className="mt-4">
          <div className="grid gap-3 border-b border-[#ece3f3] pb-3 text-sm sm:grid-cols-2">
            <div className="text-[#6b5c7b]">
              <p>Budget estimé <strong className="block text-lg text-[#24173D]">{formatBudgetAmount(model.totalCents)}</strong></p>
              <p className="mt-1 text-xs">Prévu en Production · {countLabel(model.plannedChildren, "enfant")}, {countLabel(model.plannedStaff, "adulte")} · {formatBudgetAmount(model.plannedTotalCents)}</p>
            </div>
            <p className="text-[#6b5c7b]">Coût moyen par enfant <strong className="block text-lg text-[#24173D]">{showAmount(model.perChildCents)}</strong></p>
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
                      {line.label}<span className="block text-xs font-normal text-[#6b5c7b]">{line.formula}</span>
                    </th>
                    <td className="py-2 text-right align-top whitespace-nowrap tabular-nums">{formatBudgetAmount(line.totalCents)}</td>
                    <td className="py-2 pl-3 text-right align-top whitespace-nowrap font-bold tabular-nums">{showAmount(line.perChildCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : <p className="mt-3 text-sm text-[#6b5c7b]">Publiez cette date depuis un modèle de Production pour afficher le détail de ses dépenses.</p>}
    </Card>
  );
}
