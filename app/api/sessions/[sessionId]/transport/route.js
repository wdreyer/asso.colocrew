
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { reservationMoney } from "@/src/lib/reservationMoney";
import { transportServesSession } from "@/src/lib/reservations";
import { sessionBudgetBasis, sessionBudgetRef } from "@/src/lib/serverBudgetProjection";
import { bookingChildren, sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { loadSessionBudget } from "@/src/lib/serverSessionBudget";
import { requireSessionAccess, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { SESSION_BUDGET_ACCESS } from "@/src/lib/sessionOperations";

const cents = (euros) => Math.round((Number(euros) || 0) * 100);
const cityName = (value) => String(value || "").trim().replace(/\s+/g, " ") || "Ville non renseignée";

/** Convois aller et retour de la session, avec leurs billets. */
async function sessionConvoys({ db, session, archived }) {
  const collection = db.collection(COLLECTIONS.TRANSPORTS);
  const dates = [...new Set([session.startDate, session.endDate].filter(Boolean))];
  const queries = [
    collection.where("sessionIds", "array-contains", session.id),
    ...dates.map((date) => collection.where("date", ">=", date).where("date", "<=", date + "")),
  ];
  const results = await Promise.all(queries.map((query) => query
    .select("date", "direction", "sessionIds", "sejourId", "archived", "status", "routeLabel", "departureCity", "arrivalCity", "tickets").get()));
  const unique = new Map(results.flatMap((result) => result.docs.map((entry) => [entry.id, entry])));
  return [...unique.values()].map((entry) => ({ id: entry.id, ...entry.data() })).filter((trip) => {
    if (!["aller", "retour"].includes(trip.direction)) return false;
    if (!trip.sessionIds?.length && trip.sejourId && trip.sejourId !== session.sejourId) return false;
    return transportServesSession({ ...trip, archived: !archived && trip.archived }, {
      direction: trip.direction, sessionId: session.id, startDate: session.startDate, endDate: session.endDate,
    });
  });
}

/**
 * Part d'un billet pour la session : au prorata des dossiers couverts quand le billet les liste,
 * sinon partagée entre les sessions du convoi.
 */
function ticketShare(ticket, trip, bookingIds) {
  const covered = Array.isArray(ticket.coveredReservationIds) ? ticket.coveredReservationIds : [];
  if (covered.length) return covered.filter((id) => bookingIds.has(id)).length / covered.length;
  const sessions = Array.isArray(trip.sessionIds) ? trip.sessionIds.length : 0;
  return sessions > 1 ? 1 / sessions : 1;
}

export async function GET(request, { params }) {
  try {
    const { sessionId } = await params;
    const access = await requireSessionAccess(request, sessionId, SESSION_BUDGET_ACCESS);
    const { db, session, office } = access;
    const bookings = await sessionFamilyBookings(access, { statuses: ["validated"], withMoney: true });

    const cities = new Map();
    const children = [];
    const money = { soldCents: 0, receivedCents: 0 };
    for (const entry of bookings) {
      const raw = entry.data();
      const transport = raw.transport || {};
      const departure = cityName(transport.departureCity || transport.stationName);
      const back = cityName(transport.returnCity || transport.departureCity || transport.stationName);
      const kids = bookingChildren(raw);
      const count = Math.max(kids.length, 1);
      for (const [city, direction] of [[departure, "outbound"], [back, "return"]]) {
        const row = cities.get(city) || { city, outbound: 0, return: 0 };
        row[direction] += count;
        cities.set(city, row);
      }
      if (!office) continue;
      const amounts = reservationMoney(raw);
      const transportCents = cents(amounts.transport);
      money.soldCents += transportCents;
      // Les paiements ne distinguent pas séjour et transport : la part transport suit le prix du dossier.
      if (amounts.total > 0) money.receivedCents += Math.round(cents(amounts.paid) * Math.min(amounts.transport / amounts.total, 1));
      const number = raw.numeroDeReservation || entry.id.slice(0, 8);
      kids.forEach((child, index) => children.push({
        id: entry.id + ":" + index, name: child.name, file: number, departure, back,
        // Le montant du dossier est réparti entre ses enfants, le premier prenant les centimes restants.
        amountCents: Math.floor(transportCents / count) + (index === 0 ? transportCents % count : 0),
      }));
    }
    const byCity = [...cities.values()].sort((a, b) => (b.outbound + b.return) - (a.outbound + a.return) || a.city.localeCompare(b.city, "fr"));
    const childCount = bookings.reduce((sum, entry) => sum + Math.max(bookingChildren(entry.data()).length, 1), 0);
    if (!office) return sessionJson({ scope: "direction", childCount, byCity });

    const bookingIds = new Set(bookings.map((entry) => entry.id));
    const [convoys, plans, expenses] = await Promise.all([
      sessionConvoys(access),
      loadProductionPlans(db),
      sessionBudgetRef(db, session).collection("expenses").select("postId", "amountCents", "status", "label", "date", "spentBy").get(),
    ]);
    const tickets = convoys.flatMap((trip) => (Array.isArray(trip.tickets) ? trip.tickets : []).filter((ticket) => Number(ticket.price) > 0).map((ticket) => {
      const share = ticketShare(ticket, trip, bookingIds);
      return {
        id: trip.id + ":" + ticket.id, date: String(trip.date || "").slice(0, 10), direction: trip.direction,
        label: ticket.name || trip.routeLabel || "Billet", purchased: ticket.purchased === true && !ticket.option,
        priceCents: cents(ticket.price), shareCents: Math.round(cents(ticket.price) * share), share,
      };
    })).sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label, "fr"));

    // Dépenses du budget imputées aux lignes « Transport » du plan (transferts, transport sur place…).
    const budget = await loadSessionBudget(access, { plans, write: false });
    const basis = budget.basis || sessionBudgetBasis(access, plans, budget.closure);
    const transportKeys = new Set((basis?.lines || []).filter((line) => line.category === "Transport").map((line) => line.key));
    const transportPosts = new Map(budget.posts.filter((post) => transportKeys.has(post.productionKey)).map((post) => [post.id, post]));
    const budgetExpenses = expenses.docs.map((entry) => ({ id: entry.id, ...entry.data() }))
      .filter((expense) => transportPosts.has(expense.postId) && !["rejected", "cancelled"].includes(expense.status))
      .map((expense) => ({ id: expense.id, date: expense.date, label: expense.label, post: transportPosts.get(expense.postId).label, spentBy: expense.spentBy || "", amountCents: expense.amountCents }));

    const ticketsCents = tickets.filter((ticket) => ticket.purchased).reduce((sum, ticket) => sum + ticket.shareCents, 0);
    const pendingTicketsCents = tickets.filter((ticket) => !ticket.purchased).reduce((sum, ticket) => sum + ticket.shareCents, 0);
    const budgetCents = budgetExpenses.reduce((sum, expense) => sum + expense.amountCents, 0);
    const spentCents = ticketsCents + budgetCents;
    return sessionJson({
      scope: "office", childCount, byCity, children: children.sort((a, b) => a.departure.localeCompare(b.departure, "fr") || a.name.localeCompare(b.name, "fr")),
      money: { ...money, ticketsCents, pendingTicketsCents, budgetCents, spentCents, resultCents: money.receivedCents - spentCents, expectedResultCents: money.soldCents - spentCents - pendingTicketsCents },
      tickets, budgetExpenses,
    });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
