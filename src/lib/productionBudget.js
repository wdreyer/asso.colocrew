export const PRODUCTION_REPORT_ID = "colocrew-2026";

export const PRODUCTION_UNITS = [
  { key: "fixed", label: "Forfait séjour" },
  { key: "manual", label: "Quantité libre" },
  { key: "perChild", label: "Par enfant" },
  { key: "perStaff", label: "Par membre staff" },
  { key: "perPerson", label: "Par personne" },
  { key: "perDay", label: "Par jour" },
  { key: "perNight", label: "Par nuit" },
  { key: "perChildDay", label: "Par enfant / jour" },
  { key: "perPersonDay", label: "Par personne / jour" },
  { key: "perPersonNight", label: "Par personne par nuit" },
  { key: "perStaffNight", label: "Par membre du staff / nuit" },
];

export const DEFAULT_PRODUCTION_EXPENSES = [
  { key: "accommodation", label: "Hébergement gîte", category: "Hébergement", unit: "fixed", quantity: 1, unitAmount: 8550 },
  { label: "Activités prestataires", category: "Activités", unit: "manual", quantity: 32, unitAmount: 200 },
  { label: "Pédagogie et petit matériel", category: "Péda et autre", unit: "perPerson", quantity: 1, unitAmount: 30 },
  { label: "Assurance", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 400 },
  { label: "Communication", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 500 },
  { label: "Frais animateurs", category: "RH", unit: "perStaff", quantity: 1, unitAmount: 200 },
  { label: "Frais divers", category: "Péda et autre", unit: "fixed", quantity: 1, unitAmount: 1000 },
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
  };
}

export function normalizeProductionPlan(plan) {
  const base = deepClone(DEFAULT_PRODUCTION_PLAN);
  const merged = { ...base, ...(plan || {}) };
  const rawSessions = Array.isArray(merged.sessions) && merged.sessions.length
    ? merged.sessions.map(normalizeSession)
    : base.sessions.map(normalizeSession);
  const sessions = syncSessionEndDates(rawSessions);
  const duration = sessionsDuration(sessions);
  return {
    ...merged,
    id: String(plan?.id || base.id),
    sessions,
    ageGroups: Array.isArray(merged.ageGroups) ? merged.ageGroups.map(String) : [],
    days: duration.days,
    nights: duration.nights,
    expenses: Array.isArray(plan?.expenses)
      ? plan.expenses.map(normalizeProductionExpense)
      : base.expenses.map(normalizeProductionExpense),
  };
}

function productionExpenseTotal(line, plan, staffCount) {
  const unitAmount = amount(line.unitAmount);
  const quantity = amount(line.quantity || 1);
  const children = amount(plan.childCount);
  const days = Math.max(amount(plan.days), 0);
  const nights = Math.max(amount(plan.nights), 0);
  const people = children + amount(staffCount);
  const multiplier = {
    fixed: 1,
    manual: quantity,
    perChild: children * quantity,
    perStaff: amount(staffCount) * quantity,
    perPerson: people * quantity,
    perDay: days * quantity,
    perNight: nights * quantity,
    perChildDay: children * days * quantity,
    perPersonDay: people * days * quantity,
    perPersonNight: people * nights * quantity,
    perStaffNight: amount(staffCount) * nights * quantity,
  }[line.unit] ?? 1;
  return Math.round(unitAmount * multiplier * 100) / 100;
}

function productionExpenseFormula(line, plan, staffCount) {
  const unitAmount = currency(line.unitAmount);
  const quantity = amount(line.quantity || 1);
  const children = amount(plan.childCount);
  const days = amount(plan.days);
  const nights = amount(plan.nights);
  const people = children + amount(staffCount);
  const unitLabel = PRODUCTION_UNITS.find((unit) => unit.key === line.unit)?.label || "Forfait";
  return {
    fixed: `${unitAmount}`,
    manual: `${quantity} × ${unitAmount}`,
    perChild: `${children} enfants × ${quantity} × ${unitAmount}`,
    perStaff: `${amount(staffCount)} staff × ${quantity} × ${unitAmount}`,
    perPerson: `${people} personnes × ${quantity} × ${unitAmount}`,
    perDay: `${days} jours × ${quantity} × ${unitAmount}`,
    perNight: `${nights} nuits × ${quantity} × ${unitAmount}`,
    perChildDay: `${children} enfants × ${days} jours × ${quantity} × ${unitAmount}`,
    perPersonDay: `${people} personnes × ${days} jours × ${quantity} × ${unitAmount}`,
    perPersonNight: `${people} personnes × ${nights} nuits × ${quantity} × ${unitAmount}`,
    perStaffNight: `${amount(staffCount)} staff × ${nights} nuits × ${quantity} × ${unitAmount}`,
  }[line.unit] || `${unitLabel} · ${unitAmount}`;
}

function summarizeProductionByCategory(expenses) {
  const groups = new Map();
  expenses.forEach((line) => {
    const key = line.category || "Autre";
    groups.set(key, amount(groups.get(key)) + amount(line.total));
  });
  return [...groups.entries()].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);
}

export function effectiveAnimatorCount(plan, childCount) {
  const count = childCount != null ? amount(childCount) : amount(plan.childCount);
  if (plan.animatorStaffingMode === "ratio" && amount(plan.animatorRatio) > 0) {
    return Math.ceil(count / amount(plan.animatorRatio));
  }
  return amount(plan.animatorCount);
}

function foodCostFor(plan, staffCount) {
  if (plan.mealPlan !== "autogestion") return 0;
  const people = amount(plan.childCount) + amount(staffCount);
  return Math.round(amount(plan.mealsPerDay) * amount(plan.mealCostPerPerson) * people * amount(plan.days) * 100) / 100;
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
  const calcPlan = {
    ...plan,
    childCount: options.childCount != null ? amount(options.childCount) : amount(plan.childCount),
    expenses,
  };
  const animatorCount = effectiveAnimatorCount(plan, calcPlan.childCount);
  const staffCount = amount(plan.directorCount) + animatorCount;
  const simulatedStaffCost = Math.round((
    (amount(plan.directorCount) * amount(plan.directorNetDay) * amount(plan.days))
    + (animatorCount * amount(plan.animatorNetDay) * amount(plan.days))
  ) * amount(plan.staffCostMultiplier || 1) * 100) / 100;
  const rhCost = simulatedStaffCost;
  const foodCost = foodCostFor(calcPlan, staffCount);
  const revenue = Math.round(((amount(plan.pricePerChild) * amount(calcPlan.childCount)) + amount(plan.extraRevenue)) * 100) / 100;
  const expenseRows = calcPlan.expenses.map((line) => ({
    ...line,
    total: productionExpenseTotal(line, calcPlan, staffCount),
    formula: productionExpenseFormula(line, calcPlan, staffCount),
  }));
  const operationalExpenses = expenseRows.reduce((sum, line) => sum + amount(line.total), 0);
  const totalExpenses = Math.round((operationalExpenses + rhCost + foodCost) * 100) / 100;
  const calculatedExpenseRows = [
    {
      key: "calculated-rh",
      label: "Salaires et charges RH",
      category: "RH",
      formula: `${staffCount} staff × ${amount(plan.days)} jours · coefficient ${amount(plan.staffCostMultiplier || 1).toFixed(2)}`,
      total: rhCost,
      calculated: true,
    },
    {
      key: "calculated-food",
      label: "Nourriture",
      category: "Nourriture",
      formula: plan.mealPlan === "autogestion"
        ? `${amount(plan.mealsPerDay)} repas × ${amount(plan.days)} jours × ${amount(calcPlan.childCount) + staffCount} personnes × ${currency(plan.mealCostPerPerson)}`
        : "Pension complète incluse dans l’hébergement",
      total: foodCost,
      calculated: true,
    },
  ];
  const allExpenseRows = [...expenseRows, ...calculatedExpenseRows];
  const margin = Math.round((revenue - totalExpenses) * 100) / 100;
  const marginRate = revenue > 0 ? (margin / revenue) * 100 : 0;
  const breakEvenPrice = amount(calcPlan.childCount) > 0 ? totalExpenses / amount(calcPlan.childCount) : 0;
  return {
    plan,
    childCount: amount(calcPlan.childCount),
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
