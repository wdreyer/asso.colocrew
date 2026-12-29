export const PRODUCTION_REPORT_ID = "colocrew-2026";

export const PRODUCTION_UNITS = [
  { key: "fixed", label: "Forfait séjour" },
  { key: "manual", label: "Quantité libre" },
  { key: "perChild", label: "Par enfant" },
  { key: "perStaff", label: "Par membre de l’équipe" },
  { key: "perPerson", label: "Par personne" },
  { key: "perDay", label: "Par jour" },
  { key: "perNight", label: "Par nuit" },
  { key: "perChildDay", label: "Par enfant / jour" },
  { key: "perChildNight", label: "Par enfant / nuit" },
  { key: "perStaffDay", label: "Par membre de l’équipe / jour" },
  { key: "perPersonDay", label: "Par personne / jour" },
  { key: "perPersonNight", label: "Par personne par nuit" },
  { key: "perStaffNight", label: "Par membre de l’équipe / nuit" },
];

/** Qui règle une dépense : le siège (réservations, contrats, salaires) ou la direction sur place (enveloppe). */
export const PRODUCTION_PAYERS = [
  { key: "office", label: "Siège" },
  { key: "direction", label: "Direction" },
];
export const productionPayer = (value, fallback = "office") => (value === "office" || value === "direction" ? value : fallback);

export const DEFAULT_PRODUCTION_EXPENSES = [
  { key: "accommodation", label: "Hébergement gîte", category: "Hébergement", unit: "fixed", quantity: 1, unitAmount: 8550, paidBy: "office" },
  { label: "Activités prestataires", category: "Activités", unit: "manual", quantity: 32, unitAmount: 200, paidBy: "office" },
  { label: "Pédagogie et petit matériel", category: "Péda et autre", unit: "perPerson", quantity: 1, unitAmount: 30, paidBy: "direction" },
  { label: "Assurance", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 400, paidBy: "office" },
  { label: "Communication", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 500, paidBy: "office" },
  { label: "Frais animateurs", category: "RH", unit: "perStaff", quantity: 1, unitAmount: 200, paidBy: "office" },
  { label: "Frais divers", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 1000, paidBy: "direction" },
];

export const DEFAULT_PRODUCTION_PLAN = {
  id: "simulation-o-vives",
  name: "Simulation O vives",
  linkedStayId: "",
  stayCode: "EVCC",
  location: "",
  color: "",
  ageGroups: [],
  pricePerChild: 1027.2,
  childCount: 30,
  maxChildren: 30,
  extraRevenue: 0,
  sessions: [{ startDate: "2026-08-17", endDate: "2026-08-28" }],
  days: 12,
  nights: 11,
  mealPlan: "full",
  mealsPerDay: 3,
  mealCostPerPerson: 8,
  foodPaidBy: "direction",
  directorCount: 1,
  animatorCount: 4,
  animatorStaffingMode: "manual",
  animatorRatio: 8,
  directorNetDay: 90,
  animatorNetDay: 60,
  staffCostMultiplier: 1.35,
  notes: "Modèle de base repris depuis le fichier O vives : 30 enfants, 4 anims, 1 DS, 12 jours / 11 nuits.",
  expenses: DEFAULT_PRODUCTION_EXPENSES,
};

export function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function currency(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(amount(value));
}

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function daysBetween(startDate, endDate) {
  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  return diff > 0 ? diff : 0;
}

export function addDays(dateStr, days) {
  if (!dateStr) return "";
  const [year, month, day] = String(dateStr).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function normalizeSession(session) {
  const expenseOverrides = session?.expenseOverrides && typeof session.expenseOverrides === "object"
    ? Object.fromEntries(Object.entries(session.expenseOverrides).map(([key, value]) => [key, amount(value)]))
    : {};
  return {
    startDate: session?.startDate ? String(session.startDate).slice(0, 10) : "",
    endDate: session?.endDate ? String(session.endDate).slice(0, 10) : "",
    childCount: session?.childCount == null || session.childCount === "" ? null : amount(session.childCount),
    expenseOverrides,
    sourceQuote: session?.sourceQuote ? String(session.sourceQuote) : "",
  };
}

export function syncSessionEndDates(sessions) {
  const normalized = (Array.isArray(sessions) ? sessions : []).map(normalizeSession);
  const firstSession = normalized[0];
  const durationDays = daysBetween(firstSession?.startDate, firstSession?.endDate);

  return normalized.map((session, index) => {
    if (index === 0) return session;
    return {
      ...session,
      endDate: durationDays > 0 && session.startDate
        ? addDays(session.startDate, durationDays - 1)
        : "",
    };
  });
}

function sessionsDuration(sessions) {
  const first = Array.isArray(sessions) ? sessions[0] : null;
  const days = daysBetween(first?.startDate, first?.endDate);
  return {
    days,
    nights: Math.max(days - 1, 0),
  };
}

export function normalizeProductionExpense(line) {
  return {
    key: line?.key || "",
    label: line?.label || "Nouvelle dépense",
    category: line?.category || "Autre",
    unit: PRODUCTION_UNITS.some((unit) => unit.key === line?.unit) ? line.unit : "fixed",
    quantity: amount(line?.quantity ?? 1),
    unitAmount: amount(line?.unitAmount),
    paidBy: productionPayer(line?.paidBy),
  };
}

export function normalizeProductionPlan(plan) {
  const base = deepClone(DEFAULT_PRODUCTION_PLAN);
  const merged = { ...base, ...(plan || {}) };
  const sourceSessions = plan ? plan.sessions : base.sessions;
  const rawSessions = Array.isArray(sourceSessions) && sourceSessions.length
    ? sourceSessions.map(normalizeSession)
    : [normalizeSession()];
  const sessions = syncSessionEndDates(rawSessions);
  const duration = sessionsDuration(sessions);
  return {
    ...merged,
    id: String(plan?.id || base.id),
    sessions,
    ageGroups: Array.isArray(merged.ageGroups) ? merged.ageGroups.map(String) : [],
    days: duration.days,
    nights: duration.nights,
    foodPaidBy: productionPayer(merged.foodPaidBy, "direction"),
    // Gardés dans l’ordre de saisie (ligne vide comprise) : le calcul, lui, trie et ignore les lignes incomplètes.
    animatorThresholds: (Array.isArray(merged.animatorThresholds) ? merged.animatorThresholds : [])
      .slice(0, 20).map((row) => ({ upTo: Math.max(Math.round(amount(row?.upTo)), 0), animators: Math.max(Math.round(amount(row?.animators)), 0) })),
    expenses: Array.isArray(plan?.expenses)
      ? plan.expenses.map(normalizeProductionExpense)
      : base.expenses.map(normalizeProductionExpense),
  };
}

function productionExpenseBasis(unit, { children, days, nights, staffCount, staffDays, staffNights }) {
  const people = children + staffCount;
  const personDays = children * days + staffDays;
  const personNights = children * nights + staffNights;
  const attendance = {
    perChild: [children, `${children} enfants`],
    perStaff: [staffCount, `${staffCount} adultes`],
    perPerson: [people, `${people} personnes`],
    perDay: [days, `${days} jours`],
    perNight: [nights, `${nights} nuits`],
    perChildDay: [children * days, `${children} enfants × ${days} jours`],
    perChildNight: [children * nights, `${children} enfants × ${nights} nuits`],
    perStaffDay: [staffDays, staffDays === staffCount * days ? `${staffCount} adultes × ${days} jours` : `${staffDays} jours de présence de l’équipe`],
    perStaffNight: [staffNights, staffNights === staffCount * nights ? `${staffCount} adultes × ${nights} nuits` : `${staffNights} nuitées de l’équipe`],
    perPersonDay: [personDays, personDays === people * days ? `${people} personnes × ${days} jours` : `${personDays} journées de présence (enfants et équipe)`],
    perPersonNight: [personNights, personNights === people * nights ? `${people} personnes × ${nights} nuits` : `${personNights} nuitées (enfants et équipe)`],
  };
  return attendance[unit] || [1, ""];
}

function calculateProductionExpense(line, attendance) {
  const unitAmount = currency(line.unitAmount);
  if (line.unit === "fixed") return { total: Math.round(line.unitAmount * 100) / 100, formula: unitAmount };
  const [basis, label] = productionExpenseBasis(line.unit, attendance);
  const formula = [label, line.quantity !== 1 || !label ? line.quantity : "", unitAmount]
    .filter((factor) => factor !== "").join(" × ");
  return { total: Math.round(line.unitAmount * basis * line.quantity * 100) / 100, formula };
}

function summarizeProductionByCategory(expenses) {
  const groups = new Map();
  expenses.forEach((line) => {
    const key = line.category || "Autre";
    groups.set(key, amount(groups.get(key)) + amount(line.total));
  });
  return [...groups.entries()].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);
}

/**
 * Paliers d'encadrement : « jusqu'à N enfants → X animateurs », triés, sans doublon. Au-delà du dernier
 * palier, le dernier nombre s'applique.
 */
export function normalizeAnimatorThresholds(list) {
  const rows = (Array.isArray(list) ? list : [])
    .map((row) => ({ upTo: Math.round(amount(row?.upTo)), animators: Math.round(amount(row?.animators)) }))
    .filter((row) => row.upTo > 0 && row.animators >= 0)
    .sort((a, b) => a.upTo - b.upTo);
  return rows.filter((row, index) => index === 0 || row.upTo !== rows[index - 1].upTo);
}

/** Paliers proposés à l'ouverture du mode : ceux que donne la proportion du plan, par tranches de 4 enfants. */
export function suggestedAnimatorThresholds(plan) {
  const capacity = Math.max(Math.round(amount(plan.maxChildren) || amount(plan.childCount)), 1);
  const rows = [];
  for (let upTo = 4; upTo < capacity + 4; upTo += 4) {
    const count = Math.min(upTo, capacity);
    const animators = effectiveAnimatorCount({ ...plan, animatorStaffingMode: "manual" }, count);
    if (rows.length && rows[rows.length - 1].animators === animators) rows[rows.length - 1].upTo = count;
    else rows.push({ upTo: count, animators });
  }
  return rows;
}

export function effectiveAnimatorCount(plan, childCount) {
  const count = childCount != null ? amount(childCount) : amount(plan.childCount);
  if (plan.animatorStaffingMode === "thresholds") {
    const thresholds = normalizeAnimatorThresholds(plan.animatorThresholds);
    if (thresholds.length) return (thresholds.find((row) => count <= row.upTo) || thresholds[thresholds.length - 1]).animators;
  }
  if (plan.animatorStaffingMode === "ratio" && amount(plan.animatorRatio) > 0) {
    return Math.ceil(count / amount(plan.animatorRatio));
  }
  // Saisie manuelle : le nombre d'anims vaut pour l'effectif de référence du plan. Pour un autre
  // effectif (scénario, session plus petite), il suit le même taux d'encadrement, arrondi au-dessus.
  const reference = amount(plan.childCount);
  const animators = amount(plan.animatorCount);
  if (reference > 0 && count !== reference) return Math.ceil((count * animators) / reference);
  return animators;
}

/** Remplissages comparés dans la production : part de la capacité du séjour. */
export const PRODUCTION_SCENARIOS = [
  { key: "low", label: "Prudent", rate: 0.6 },
  { key: "mid", label: "Réaliste", rate: 0.8 },
  { key: "full", label: "Complet", rate: 1 },
];

export function productionScenarios(plan) {
  const capacity = amount(plan.maxChildren) || amount(plan.childCount);
  return PRODUCTION_SCENARIOS.map((scenario) => {
    const childCount = Math.round(capacity * scenario.rate);
    return { ...scenario, capacity, computed: computeProduction(plan, { childCount }) };
  });
}

export function computeProduction(planInput, options = {}) {
  const plan = normalizeProductionPlan(planInput);
  const expenseOverrides = options.expenseOverrides && typeof options.expenseOverrides === "object"
    ? options.expenseOverrides
    : {};
  const expenses = plan.expenses.map((line) => (
    line.key && Object.prototype.hasOwnProperty.call(expenseOverrides, line.key)
      ? { ...line, unitAmount: amount(expenseOverrides[line.key]) }
      : line
  ));
  const staffing = options.staffing;
  const children = amount(options.childCount ?? plan.childCount);
  const days = options.days ?? plan.days;
  const nights = Math.max(days - 1, 0);
  const animatorCount = effectiveAnimatorCount(plan, children);
  const staffCount = staffing?.count ?? (amount(plan.directorCount) + animatorCount);
  const staffDays = staffing?.days ?? staffCount * days;
  const staffNights = staffing?.nights ?? staffCount * nights;
  const directorDays = staffing?.directorDays ?? amount(plan.directorCount) * days;
  const animatorDays = staffing?.animatorDays ?? animatorCount * days;
  const multiplier = amount(plan.staffCostMultiplier || 1);
  const simulatedStaffCost = Math.round((
    directorDays * amount(plan.directorNetDay) + animatorDays * amount(plan.animatorNetDay)
  ) * multiplier * 100) / 100;
  const rhCost = simulatedStaffCost;
  const attendance = { children, days, nights, staffCount, staffDays, staffNights };
  const [mealDays, mealBasis] = productionExpenseBasis("perPersonDay", attendance);
  const meals = plan.mealPlan === "autogestion";
  const foodCost = meals ? Math.round(amount(plan.mealsPerDay) * amount(plan.mealCostPerPerson) * mealDays * 100) / 100 : 0;
  const revenue = Math.round((amount(plan.pricePerChild) * children + amount(plan.extraRevenue)) * 100) / 100;
  const expenseRows = expenses.map((line) => ({
    ...line,
    ...calculateProductionExpense(line, attendance),
  }));

  const operationalExpenses = expenseRows.reduce((sum, line) => sum + amount(line.total), 0);
  const totalExpenses = Math.round((operationalExpenses + rhCost + foodCost) * 100) / 100;
  const calculatedExpenseRows = [
    {
      key: "calculated-rh",
      label: "Salaires et charges RH",
      category: "RH",
      formula: staffing
        ? `(${directorDays} j de direction × ${currency(plan.directorNetDay)} + ${animatorDays} j d’animation × ${currency(plan.animatorNetDay)}) × ${multiplier.toFixed(2)}`
        : `${staffCount} adultes × ${days} jours · coefficient ${multiplier.toFixed(2)}`,
      total: rhCost,
      paidBy: "office",
      calculated: true,
    },
    {
      key: "calculated-food",
      label: "Nourriture",
      category: "Nourriture",
      formula: meals
        ? `${amount(plan.mealsPerDay)} repas × ${mealBasis} × ${currency(plan.mealCostPerPerson)}`
        : "Pension complète incluse dans l’hébergement",
      total: foodCost,
      paidBy: plan.foodPaidBy,
      calculated: true,
    },
  ];
  const allExpenseRows = [...expenseRows, ...calculatedExpenseRows];
  // Répartition siège / direction : l'enveloppe direction est ce que la direction dépense sur place.
  const directionExpenses = Math.round(allExpenseRows
    .reduce((sum, line) => (line.paidBy === "direction" ? sum + amount(line.total) : sum), 0) * 100) / 100;
  const officeExpenses = Math.round((totalExpenses - directionExpenses) * 100) / 100;
  const margin = Math.round((revenue - totalExpenses) * 100) / 100;
  const marginRate = revenue > 0 ? (margin / revenue) * 100 : 0;
  const breakEvenPrice = children > 0 ? totalExpenses / children : 0;
  return {
    plan,
    childCount: children,
    animatorCount,
    staffCount,
    simulatedStaffCost,
    rhCost,
    foodCost,
    revenue,
    expenseRows,
    calculatedExpenseRows,
    allExpenseRows,
    operationalExpenses,
    totalExpenses,
    officeExpenses,
    directionExpenses,
    margin,
    marginRate,
    breakEvenPrice,
    categories: summarizeProductionByCategory(allExpenseRows),
  };
}

export function sessionChildCount(plan, session) {
  return session?.childCount == null ? amount(plan.childCount) : amount(session.childCount);
}

export function computeProductionSession(plan, session) {
  return computeProduction(plan, {
    childCount: sessionChildCount(plan, session),
    expenseOverrides: session?.expenseOverrides || {},
  });
}
