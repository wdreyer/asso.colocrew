
import { createHash } from "node:crypto";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { reservationChildCount } from "@/src/lib/reservations";
import { PRODUCTION_REPORT_ID, normalizeProductionPlan, computeProduction, computeProductionSession } from "@/src/lib/productionBudget";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { directionSession, isDirectionAssignment } from "@/src/lib/sessionOperations";

export function confirmedChildCount(bookings) {
  return bookings.reduce((count, entry) => count + reservationChildCount(entry.data()), 0);
}

export async function sessionBudgetProjection(access) {
  const { db, session, productionPlanId } = access;
  const [bookings, report] = await Promise.all([
    sessionFamilyBookings(access),
    db.collection(COLLECTIONS.ACCOUNTING_REPORTS).doc(PRODUCTION_REPORT_ID).get(),
  ]);
  const confirmed = confirmedChildCount(bookings);
  const plans = report.data()?.production?.plans;
  const datedPlans = (Array.isArray(plans) ? plans : [])
    .filter((plan) => Array.isArray(plan?.sessions) && plan.sessions.some((date) => String(date?.startDate || "").slice(0, 10) === session.startDate));
  const keyedPlan = datedPlans.find((plan) => productionPlanId && plan.id === productionPlanId
    && (!plan.linkedStayId || plan.linkedStayId === session.sejourId));
  const linked = datedPlans.filter((plan) => plan.linkedStayId === session.sejourId);
  const input = keyedPlan || (linked.length === 1 ? linked[0] : null);
  if (!input) return { confirmed, model: null };

  const plan = normalizeProductionPlan(input);
  const week = plan.sessions.find((date) => date.startDate === session.startDate);
  const planned = computeProductionSession(plan, week);
  const current = computeProduction(plan, { childCount: confirmed, expenseOverrides: week.expenseOverrides });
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
    confirmed,
    model: {
      name: plan.name,
      plannedChildren: planned.childCount,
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

export async function sessionBudgetDirectors(access) {
  const { db, session } = access;
  const contracts = db.collection(COLLECTIONS.STAFF_CONTRACTS);
  const collections = [
    contracts.where("sessionId", "==", session.id),
    contracts.where("week", "==", session.week),
  ];
  const fields = ["sessionId", "memberId", "memberName", "roleKey", "role", "deleted", "archived", "status",
    "startDate", "endDate", "stay", "stayCode", "sejourId", "week", "season"];
  const [matched, legacy] = await Promise.all(collections.map((query) => query.select(...fields).get()));
  const candidates = matched.docs.concat(legacy.docs.filter((entry) => !entry.data().sessionId));
  const results = await Promise.all(candidates.map(async (entry) => {
    const contract = entry.data();
    return await isSessionDirector(contract, access)
      ? { id: entry.id, name: contract.memberName || "Direction", role: contract.role || "Direction", lead: contract.roleKey === "ds" }
      : null;
  }));
  return results.filter(Boolean).sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name, "fr"));
}
