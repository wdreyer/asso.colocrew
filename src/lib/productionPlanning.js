import { stayVisibility } from "./stayLifecycle";

export const PRODUCTION_STAY_TYPES = [
  { key: "winter", label: "Sports d’hiver" },
  { key: "ocean", label: "Surf et océan" },
  { key: "outdoor", label: "Nature et aventure" },
  { key: "arts", label: "Arts et culture" },
  { key: "multi", label: "Multi-activités" },
  { key: "other", label: "Autres séjours" },
];

export function productionStayType(plan) {
  if (plan.stayType === "") return "";
  const explicit = PRODUCTION_STAY_TYPES.find((type) => type.key === plan.stayType);
  if (explicit) return explicit.key;
  const name = [plan.name, plan.stayCode].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(ski|neige|snow|hiver)/.test(name)) return "winter";
  if (/\b(surf|ocean|mcsc|voile)/.test(name)) return "ocean";
  if (/\b(aventure|nature|rando|eaux vives|evcc|escalade|rafting)/.test(name)) return "outdoor";
  if (/\b(art|music|theatre|cinema|danse)/.test(name)) return "arts";
  if (/\bmulti[ -]?activit/.test(name)) return "multi";
  return "";
}

export function productionPlanIsValidated(plan, linkedStay) {
  if (plan.planningStatus === "validated") return true;
  if (plan.planningStatus === "idea" || !linkedStay) return false;
  const status = stayVisibility(linkedStay);
  return status === "online" || status === "offline";
}
