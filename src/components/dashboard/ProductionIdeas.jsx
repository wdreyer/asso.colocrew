import { FaArrowRight, FaCalendarAlt, FaMapMarkerAlt, FaMountain, FaPalette, FaRegLightbulb, FaSnowflake, FaThLarge, FaWater } from "react-icons/fa";
import { Badge, EmptyState } from "@/src/components/espace/ui";
import { productionStayType } from "@/src/lib/productionPlanning";
import { formatDateRange } from "@/src/lib/sessionCatalog";
import { isDatedStaySession } from "@/src/lib/stayLifecycle";

const typeStyles = {
  winter: { icon: FaSnowflake, style: "bg-[#eaf2fc] text-[#315f91]" },
  ocean: { icon: FaWater, style: "bg-[#e5f5f4] text-[#1f6b65]" },
  outdoor: { icon: FaMountain, style: "bg-[#eef4e7] text-[#4c6639]" },
  arts: { icon: FaPalette, style: "bg-[#f8eaf3] text-[#9c3668]" },
  multi: { icon: FaThLarge, style: "bg-[#faefdc] text-[#815821]" },
  other: { icon: FaRegLightbulb, style: "bg-[#f0eaf7] text-[#644880]" },
  unspecified: { icon: FaRegLightbulb, style: "bg-[#f0eaf7] text-[#644880]" },
};

function IdeaCard({ plan, onOpen }) {
  const { icon: Icon, style } = typeStyles[productionStayType(plan) || "unspecified"];
  const dates = plan.sessions.filter(isDatedStaySession).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const first = dates[0];
  const timing = first ? formatDateRange(first.startDate, first.endDate) : "Dates à définir";
  const name = plan.name || "Séjour sans nom";

  return (
    <li className="min-w-0">
      <button type="button" aria-label={name} onClick={() => onOpen(plan.id)}
        className="group flex h-full w-full flex-col items-start gap-3 rounded-2xl border border-[#e7dcec] bg-white p-4 text-left shadow-sm transition hover:border-[#c89fbc] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8336A] sm:p-5">
        <span className="flex w-full items-center justify-between gap-2">
          <span className={"grid size-10 shrink-0 place-items-center rounded-xl " + style}><Icon aria-hidden="true" /></span>
          {plan.childCount > 0 && <Badge>{plan.childCount} {plan.childCount === 1 ? "enfant prévu" : "enfants prévus"}</Badge>}
        </span>
        <span className="break-words text-lg font-bold leading-tight text-[#24173D]">{name}</span>
        <span className="flex w-full flex-col items-start gap-1.5 text-sm text-[#5e4d6d]">
          {plan.location && <span className="flex items-start gap-2"><FaMapMarkerAlt aria-hidden="true" className="mt-0.5 shrink-0 text-[#9c2a59]" />{plan.location}</span>}
          <span className="flex items-start gap-2"><FaCalendarAlt aria-hidden="true" className="mt-0.5 shrink-0 text-[#9c2a59]" />
            <span>{timing}{dates.length > 1 && <span className="ml-1 text-[#6b5c7b]">· +{dates.length - 1} session{dates.length > 2 ? "s" : ""}</span>}</span>
          </span>
        </span>
        <span className="mt-auto flex w-full items-center justify-between gap-2 border-t border-[#eee6f3] pt-3 text-sm font-bold text-[#932351]">
          Ouvrir le plan <FaArrowRight aria-hidden="true" className="size-3 transition group-hover:translate-x-0.5" />
        </span>
      </button>
    </li>
  );
}

// Période de vacances, d'après la première session datée du séjour.
const PERIODS = [
  { months: [1, 2, 3], label: "Hiver" },
  { months: [4, 5, 6], label: "Printemps" },
  { months: [7, 8, 9], label: "Été" },
  { months: [10, 11], label: "Toussaint" },
  { months: [12], label: "Noël" },
];

function firstDatedSession(plan) {
  return plan.sessions.filter(isDatedStaySession).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] || null;
}

function periodOf(plan) {
  const first = firstDatedSession(plan);
  if (!first) return { key: "~", label: "Dates à définir" };
  const year = first.startDate.slice(0, 4);
  const index = PERIODS.findIndex((period) => period.months.includes(Number(first.startDate.slice(5, 7))));
  return { key: year + "-" + index, label: PERIODS[index].label + " " + year };
}

export default function ProductionIdeas({ plans, onOpen }) {
  if (!plans.length) return <EmptyState title="Aucun séjour en réflexion">Les nouvelles idées apparaîtront ici.</EmptyState>;
  const groups = new Map();
  for (const plan of plans) {
    const period = periodOf(plan);
    if (!groups.has(period.key)) groups.set(period.key, { ...period, items: [] });
    groups.get(period.key).items.push(plan);
  }
  const sorted = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  sorted.forEach((group) => group.items.sort((a, b) =>
    (firstDatedSession(a)?.startDate || "").localeCompare(firstDatedSession(b)?.startDate || "")
    || String(a.name || "").localeCompare(String(b.name || ""), "fr")));

  return (
    <div className="grid gap-8">
      {sorted.map((group) => (
        <section key={group.key} aria-label={group.label} className="min-w-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-[#24173D]">{group.label}</h2>
            <Badge>{group.items.length}</Badge>
          </div>
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map((plan) => <IdeaCard key={plan.id} plan={plan} onOpen={onOpen} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}
