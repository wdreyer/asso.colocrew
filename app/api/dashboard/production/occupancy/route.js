import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { productionStaysByPlan } from "@/src/lib/productionPlanning";
import { reservationMoney } from "@/src/lib/reservationMoney";
import { normalizeReservationStatus, reservationChildCount } from "@/src/lib/reservations";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { adminDb } from "@/src/lib/serverFirebase";
import { loadProductionPlans } from "@/src/lib/serverProductionPlans";
import { sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { buildSessionCatalog } from "@/src/lib/sessionCatalog";
import { sessionBudgetRef } from "@/src/lib/serverBudgetProjection";
import { isDirectionBudgetPost } from "@/src/lib/sessionOperations";

/**
 * Montant transport d'une inscription rangé par ville. Un aller et un retour par deux villes différentes
 * comptent pour moitié dans chacune, comme le prix affiché aux familles (moyenne des deux gares).
 */
function addTransportByCity(byCity, booking, fee) {
  const departure = String(booking.transport?.departureCity || booking.transport?.stationName || "").trim();
  const back = String(booking.transport?.returnCity || "").trim();
  const cities = back && departure && back.toLowerCase() !== departure.toLowerCase() ? [departure, back] : [departure || back || "Ville non renseignée"];
  const children = reservationChildCount(booking);
  for (const city of cities) {
    const entry = byCity[city] ||= { amount: 0, children: 0 };
    entry.amount = Math.round((entry.amount + fee / cities.length) * 100) / 100;
    entry.children += children;
  }
}

export async function GET(request) {
  try {
    await requireDashboardSection(request, ["production"]);
    const db = adminDb();
    const [plans, stays] = await Promise.all([
      loadProductionPlans(db),
      db.collection(COLLECTIONS.SEJOURS).select("name", "dates", "productionPlanId").get(),
    ]);
    const visiblePlans = plans.filter((plan) => !plan.removedFromProduction);
    const catalogStays = stays.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    const linked = productionStaysByPlan(visiblePlans, catalogStays);
    const stayIds = new Set([...linked.values()].filter(Boolean).map((stay) => stay.id));
    const catalog = buildSessionCatalog(catalogStays);
    const sessions = catalog.filter((session) => stayIds.has(session.sejourId));

    const counts = await Promise.all(sessions.map(async (session) => {
      const budgetRef = sessionBudgetRef(db, session);
      const [bookings, budgetDoc, expenses] = await Promise.all([
        sessionFamilyBookings({ db, session, getCatalog: () => catalog }, {
          statuses: ["validated", "waitlist"], includeArchived: false, withMoney: true,
        }),
        budgetRef.get(),
        budgetRef.collection("expenses").select("amountCents", "status", "postId").get(),
      ]);
      // Budget de la session : montant accordé aux postes et dépenses engagées (hors refusées ou annulées),
      // en tout et pour l'enveloppe de la direction.
      const posts = budgetDoc.data()?.posts || [];
      const directionPosts = new Set(posts.filter(isDirectionBudgetPost).map((post) => post.id));
      const budget = { allocated: 0, spent: 0, direction: { allocated: 0, spent: 0 } };
      for (const post of posts) {
        const cents = Number(post.amountCents) || 0;
        budget.allocated += cents;
        if (directionPosts.has(post.id)) budget.direction.allocated += cents;
      }
      for (const entry of expenses.docs) {
        if (["rejected", "cancelled"].includes(entry.get("status"))) continue;
        const cents = Number(entry.get("amountCents")) || 0;
        budget.spent += cents;
        if (directionPosts.has(entry.get("postId"))) budget.direction.spent += cents;
      }
      for (const scope of [budget, budget.direction]) {
        scope.allocated /= 100;
        scope.spent /= 100;
      }
      budget.configured = posts.length > 0;
      const totals = { validated: 0, waitlist: 0 };
      // Ventes des inscriptions validées : séjour et transport séparés, pour la production.
      const sales = { stay: 0, transport: 0, priced: 0, unpriced: 0, byCity: {} };
      for (const entry of bookings) {
        const booking = entry.data();
        const status = normalizeReservationStatus(booking.status);
        totals[status] += reservationChildCount(booking);
        if (status !== "validated") continue;
        const money = reservationMoney(booking);
        if (!money.priced) { sales.unpriced += 1; continue; }
        sales.priced += 1;
        sales.stay += money.stay;
        sales.transport += money.transport;
        if (money.transport > 0) addTransportByCity(sales.byCity, booking, money.transport);
      }
      sales.stay = Math.round(sales.stay * 100) / 100;
      sales.transport = Math.round(sales.transport * 100) / 100;
      return [session.id, { ...totals, sales, budget }];
    }));
    return sessionJson({ counts: Object.fromEntries(counts) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
