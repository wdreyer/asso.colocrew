
import { createHash } from "node:crypto";
import { reservationChildCount } from "@/src/lib/reservations";
import { normalizeProductionPlan, computeProduction, computeProductionSession } from "@/src/lib/productionBudget";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { directionSession, isDirectionAssignment } from "@/src/lib/sessionOperations";

export function sessionBudgetRef(db, session) {
  return db.collection("session_budgets").doc(session.id);
}

export function confirmedChildCount(bookings) {
  return bookings.reduce((count, entry) => count + reservationChildCount(entry.data()), 0);
}

const DAY_MS = 86400000;

function dateDay(value) {
  const date = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) / DAY_MS : NaN;
}

function sessionStaffing(session, entries) {
  const firstDay = dateDay(session.startDate);
  const lastDay = firstDay + Math.max(session.days - 1, 0);
  const members = new Map();
  for (const entry of entries) {
    const contract = entry.data();
    const starts = dateDay(contract.startDate);
    const ends = dateDay(contract.endDate);
    const start = Number.isFinite(starts) ? Math.max(starts, firstDay) : firstDay;
    const end = Number.isFinite(ends) ? Math.min(ends, lastDay) : lastDay;
    if (start > end) continue;

    const member = members.get(contract.memberId) || { days: new Map(), nights: new Set() };
    members.set(contract.memberId, member);
    const role = String(contract.roleKey || contract.role || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const direction = isDirectionAssignment({ ...contract, archived: false });
    const priority = direction ? 2 : ["benevole", "benevolat"].includes(role) ? 0 : 1;
    for (let day = start; session.days && day <= end; day += 1) {
      // A person with overlapping contracts is present only once per day.
      member.days.set(day, Math.max(priority, member.days.get(day) || 0));
      if (day < end) member.nights.add(day);
    }
  }

  const staffing = { count: members.size, days: 0, nights: 0, directorDays: 0, animatorDays: 0 };
  for (const member of members.values()) {
    staffing.days += member.days.size;
    staffing.nights += member.nights.size;
    for (const priority of member.days.values()) {
      if (priority === 2) staffing.directorDays += 1;
      if (priority === 1) staffing.animatorDays += 1;
    }
  }
  return staffing;
}

/** Plan de Production d'une session : celui de la fiche séjour, sinon le seul plan lié à cette date. */
export function findSessionPlan(plans, session, productionPlanId) {
  const datedPlans = plans
    .filter((plan) => Array.isArray(plan?.sessions) && plan.sessions.some((date) => String(date?.startDate || "").slice(0, 10) === session.startDate));
  const keyedPlan = datedPlans.find((plan) => productionPlanId && plan.id === productionPlanId
    && (!plan.linkedStayId || plan.linkedStayId === session.sejourId));
  const linked = datedPlans.filter((plan) => plan.linkedStayId === session.sejourId);
  return keyedPlan || (linked.length === 1 ? linked[0] : null);
}

/** Référence stable de chaque ligne de dépense d'un plan, partagée par le budget et le prévisionnel. */
export function productionLineKeys(plan, rows) {
  const counts = new Map();
  return rows.map((line) => {
    const name = JSON.stringify([plan.id, line.key || [line.label, line.category, line.unit]]);
    const duplicate = (counts.get(name) || 0) + 1;
    counts.set(name, duplicate);
    return createHash("sha256").update(name + ":" + duplicate).digest("hex").slice(0, 24);
  });
}

const cents = (amount) => Math.round(amount * 100);

/**
 * Montants du budget calculés depuis le plan. Avant la clôture des ventes : l'effectif prévu du plan.
 * Après : l'effectif final enregistré à la clôture (enfants validés, équipe affectée sinon celle du plan).
 */
export function sessionBudgetBasis({ session, productionPlanId }, plans, closure = null) {
  const input = findSessionPlan(plans, session, productionPlanId);
  if (!input) return null;
  const plan = normalizeProductionPlan(input);
  const week = plan.sessions.find((date) => date.startDate === session.startDate);
  const result = closure
    ? computeProduction(plan, {
      childCount: Number(closure.childCount) || 0,
      days: session.days,
      staffing: closure.staffing?.count > 0 ? closure.staffing : undefined,
      expenseOverrides: week?.expenseOverrides,
    })
    : computeProductionSession(plan, week);
  const keys = productionLineKeys(plan, result.allExpenseRows);
  return {
    name: plan.name,
    source: closure ? "final" : "plan",
    childCount: result.childCount,
    staffCount: result.staffCount,
    lines: result.allExpenseRows.map((line, index) => ({
      key: keys[index], label: line.label, category: line.category || "", paidBy: line.paidBy, cents: cents(line.total), formula: line.formula,
    })),
  };
}

export { sessionStaffing };

/**
 * Dépenses du plan pour un nombre d'enfants choisi (ex. 20 et 32) : l'équipe suit le taux
 * d'encadrement du plan. Chaque ligne est rangée sous sa référence de budget.
 */
export function sessionBudgetScenarios({ session, productionPlanId }, plans, counts) {
  const input = findSessionPlan(plans, session, productionPlanId);
  if (!input) return [];
  const plan = normalizeProductionPlan(input);
  const week = plan.sessions.find((date) => date.startDate === session.startDate);
  return counts.map((childCount) => {
    const result = computeProduction(plan, { childCount, days: session.days, expenseOverrides: week?.expenseOverrides });
    const keys = productionLineKeys(plan, result.allExpenseRows);
    return {
      childCount, staffCount: result.staffCount, totalCents: cents(result.totalExpenses), revenueCents: cents(result.revenue),
      lines: Object.fromEntries(keys.map((key, index) => [key, cents(result.allExpenseRows[index].total)])),
    };
  });
}

/** Effectifs proposés pour la prévision quand rien n'est encore choisi : 20 enfants et la capacité du plan. */
export function defaultScenarioCounts({ session, productionPlanId }, plans) {
  const input = findSessionPlan(plans, session, productionPlanId);
  const count = Number(input?.maxChildren) || Number(input?.childCount) || 0;
  if (count <= 0) return [];
  return count > 20 ? [20, count] : [count];
}

export async function sessionBudgetProjection(access, assignments = sessionContractEntries(access), loadedPlans = null) {
  const { db, session, productionPlanId } = access;
  const [bookings, plans, entries] = await Promise.all([
    sessionFamilyBookings(access, { includeArchived: access.archived }),
    loadedPlans || loadProductionPlans(db),
    assignments,
  ]);
  const confirmed = confirmedChildCount(bookings);
  const staffing = sessionStaffing(session, entries);
  const attendance = { confirmed, assignedAdults: staffing.count, people: confirmed + staffing.count };
  const input = findSessionPlan(plans, session, productionPlanId);
  if (!input) return { ...attendance, model: null };

  const plan = normalizeProductionPlan(input);
  const week = plan.sessions.find((date) => date.startDate === session.startDate);
  const planned = computeProductionSession(plan, week);
  // Sans équipe affectée, l'équipe suit le taux d'encadrement du plan pour ces enfants validés.
  const current = computeProduction(plan, {
    childCount: confirmed,
    days: session.days,
    staffing: staffing.count > 0 ? staffing : undefined,
    expenseOverrides: week.expenseOverrides,
  });
  const perChild = (amount) => confirmed > 0 ? Math.round(cents(amount) / confirmed) : null;
  const keys = productionLineKeys(plan, current.allExpenseRows);
  const lines = current.allExpenseRows.map((line, index) => {
    return {
      key: keys[index],
      label: line.label,
      paidBy: line.paidBy,
      formula: line.formula,
      totalCents: cents(line.total),
      perChildCents: perChild(line.total),
      plannedCents: cents(planned.allExpenseRows[index].total),
      plannedFormula: planned.allExpenseRows[index].formula,
    };
  });

  return {
    ...attendance,
    model: {
      name: plan.name,
      plannedChildren: planned.childCount,
      plannedStaff: planned.staffCount,
      plannedTotalCents: cents(planned.totalExpenses),
      totalCents: cents(current.totalExpenses),
      currentStaff: current.staffCount,
      staffFromPlan: staffing.count === 0,
      directionCents: cents(current.directionExpenses),
      plannedDirectionCents: cents(planned.directionExpenses),
      perChildCents: perChild(current.totalExpenses),
      lines,
    },
  };
}

export async function isSessionDirector(contract, access) {
  if (!isDirectionAssignment(contract) || !contract.memberId) return false;
  const sessions = contract.sessionId ? [access.session] : await access.getCatalog();
  return directionSession(contract, sessions)?.id === access.session.id;
}

export async function sessionBudgetDirectors(access, assignments) {
  const candidates = await assignments;
  const results = await Promise.all(candidates.map(async (entry) => {
    const contract = entry.data();
    return await isSessionDirector(contract, access)
      ? { id: entry.id, name: contract.memberName || "Direction", role: contract.role || "Direction", lead: contract.roleKey === "ds" }
      : null;
  }));
  return results.filter(Boolean).sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name, "fr"));
}
