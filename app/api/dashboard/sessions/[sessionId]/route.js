
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { SESSION_DASHBOARD_SECTIONS } from "@/src/lib/dashboardSessions";
import { normalizeReservationStatus, reservationChildCount, sessionFillState, transportServesSession } from "@/src/lib/reservations";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { readSessionContext, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { sessionBudgetRef } from "@/src/lib/serverBudgetProjection";
import { budgetSummary, CHILD_DOCUMENT_ACCESS, isDirectionAssignment, isDirectionBudgetPost, SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

async function enrollmentFor(access, includeRequests) {
  const statuses = includeRequests ? ["pending", "validated", "waitlist"] : ["validated"];
  const bookings = await sessionFamilyBookings(access, { statuses, includeArchived: access.archived });
  const children = { validated: 0, pending: 0, waitlist: 0 };
  for (const entry of bookings) {
    const booking = entry.data();
    children[normalizeReservationStatus(booking.status)] += reservationChildCount(booking);
  }
  return {
    ...sessionFillState(access.session.capacity, children),
    ...(includeRequests ? { pending: children.pending, waitlist: children.waitlist } : {}),
  };
}

async function teamFor(access) {
  const entries = await sessionContractEntries(access);
  const people = new Map();
  for (const entry of entries) {
    const contract = entry.data();
    const item = people.get(contract.memberId) || {
      id: contract.memberId, name: contract.memberName || "", roles: [], direction: false,
    };
    if (!item.name && contract.memberName) item.name = contract.memberName;
    if (contract.role && !item.roles.includes(contract.role)) item.roles.push(contract.role);
    item.direction ||= isDirectionAssignment({ ...contract, archived: false });
    people.set(contract.memberId, item);
  }
  const unnamed = [...people.values()].filter((item) => !item.name);
  if (unnamed.length) {
    const members = access.db.collection(COLLECTIONS.STAFF_MEMBERS);
    const snapshots = await access.db.getAll(...unnamed.map((item) => members.doc(item.id)), { fieldMask: ["firstName", "lastName", "name"] });
    for (const snapshot of snapshots) {
      const member = snapshot.data() || {};
      people.get(snapshot.id).name = member.name || [member.firstName, member.lastName].filter(Boolean).join(" ") || "Membre de l’équipe";
    }
  }
  return [...people.values()].sort((a, b) => Number(b.direction) - Number(a.direction) || a.name.localeCompare(b.name, "fr"));
}

async function budgetFor(access) {
  const ref = sessionBudgetRef(access.db, access.session);
  const [budget, expenses] = await Promise.all([
    ref.get(),
    ref.collection("expenses").select("amountCents", "postId", "status").get(),
  ]);
  const posts = budget.data()?.posts || [];
  const records = expenses.docs.map((entry) => entry.data());
  const direction = budgetSummary(posts.filter(isDirectionBudgetPost), records).total;
  const office = budgetSummary(posts.filter((post) => !isDirectionBudgetPost(post)), records).total;
  return {
    ...direction,
    configured: posts.length > 0,
    officeCents: office.amountCents,
    officeSpentCents: office.spentCents,
  };
}

async function convoysFor(access) {
  const { db, session, archived } = access;
  const collection = db.collection(COLLECTIONS.TRANSPORTS);
  const dates = [...new Set([session.startDate, session.endDate].filter(Boolean))];
  const queries = [
    collection.where("sessionIds", "array-contains", session.id),
    ...dates.map((date) => collection.where("date", ">=", date).where("date", "<=", date + "\uf8ff")),
  ];
  const results = await Promise.all(queries.map((query) => query
    .select("date", "direction", "sessionIds", "sejourId", "archived", "status", "routeLabel", "departureCity", "arrivalCity").get()));
  const unique = new Map(results.flatMap((result) => result.docs.map((entry) => [entry.id, entry])));
  return [...unique.values()].flatMap((entry) => {
    const trip = entry.data();
    if (!["aller", "retour"].includes(trip.direction)) return [];
    if (!trip.sessionIds?.length && trip.sejourId && trip.sejourId !== session.sejourId) return [];
    if (!transportServesSession({ ...trip, archived: !archived && trip.archived }, {
      direction: trip.direction, sessionId: session.id, startDate: session.startDate, endDate: session.endDate,
    })) return [];
    const name = trip.routeLabel || [trip.departureCity, trip.arrivalCity].filter(Boolean).join(" → ") || "Convoyage";
    return [{ id: entry.id, direction: trip.direction, date: String(trip.date || "").slice(0, 10), name, status: trip.status || "" }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "fr"));
}

export async function GET(request, { params }) {
  try {
    const actor = await requireDashboardSection(request, SESSION_DASHBOARD_SECTIONS);
    const { sessionId } = await params;
    const db = adminDb();
    const access = { db, ...(await readSessionContext(db, sessionId)) };
    const can = (section) => actor.isAdmin || actor.sections.includes(section);
    const canSeeCounts = ["reservations", SESSION_BUDGET_ACCESS, CHILD_DOCUMENT_ACCESS, "transport"].some(can);
    const [enrollment, team, budget, convoys] = await Promise.all([
      canSeeCounts ? enrollmentFor(access, can("reservations")) : undefined,
      can("hr") ? teamFor(access) : undefined,
      can(SESSION_BUDGET_ACCESS) ? budgetFor(access) : undefined,
      can("transport") ? convoysFor(access) : undefined,
    ]);
    return sessionJson({ enrollment, team, budget, convoys });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
