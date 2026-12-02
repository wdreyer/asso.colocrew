
import { createHash } from "node:crypto";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { reservationChildCount } from "@/src/lib/reservations";
import { PRODUCTION_REPORT_ID, normalizeProductionPlan, computeProduction, computeProductionSession } from "@/src/lib/productionBudget";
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

export async function sessionBudgetProjection(access, assignments = sessionContractEntries(access)) {
  const { db, session, productionPlanId } = access;
  const [bookings, report, entries] = await Promise.all([
    sessionFamilyBookings(access, { includeArchived: access.archived }),
    db.collection(COLLECTIONS.ACCOUNTING_REPORTS).doc(PRODUCTION_REPORT_ID).get(),
    assignments,
  ]);
  const confirmed = confirmedChildCount(bookings);
  const staffing = sessionStaffing(session, entries);
  const attendance = { confirmed, assignedAdults: staffing.count, people: confirmed + staffing.count };
  const plans = report.data()?.production?.plans;
  const datedPlans = (Array.isArray(plans) ? plans : [])
    .filter((plan) => Array.isArray(plan?.sessions) && plan.sessions.some((date) => String(date?.startDate || "").slice(0, 10) === session.startDate));
  const keyedPlan = datedPlans.find((plan) => productionPlanId && plan.id === productionPlanId
    && (!plan.linkedStayId || plan.linkedStayId === session.sejourId));
  const linked = datedPlans.filter((plan) => plan.linkedStayId === session.sejourId);
  const input = keyedPlan || (linked.length === 1 ? linked[0] : null);
  if (!input) return { ...attendance, model: null };

  const plan = normalizeProductionPlan(input);
  const week = plan.sessions.find((date) => date.startDate === session.startDate);
  const planned = computeProductionSession(plan, week);
  const current = computeProduction(plan, {
    childCount: confirmed,
    days: session.days,
    staffing,
    expenseOverrides: week.expenseOverrides,
  });
  const cents = (amount) => Math.round(amount * 100);
  const perChild = (amount) => confirmed > 0 ? Math.round(cents(amount) / confirmed) : null;
  const counts = new Map();
  const lines = current.allExpenseRows.map((line, index) => {
    const name = JSON.stringify([plan.id, line.key || [line.label, line.category, line.unit]]);
    const duplicate = (counts.get(name) || 0) + 1;
    counts.set(name, duplicate);
    return {
      key: createHash("sha256").update(name + ":" + duplicate).digest("hex").slice(0, 24),
      label: line.label,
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
