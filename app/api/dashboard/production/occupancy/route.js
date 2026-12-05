import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { PRODUCTION_REPORT_ID } from "@/src/lib/productionBudget";
import { productionStaysByPlan } from "@/src/lib/productionPlanning";
import { reservationMoney } from "@/src/lib/reservationMoney";
import { normalizeReservationStatus, reservationChildCount } from "@/src/lib/reservations";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { sessionFamilyBookings } from "@/src/lib/serverChildDocuments";
import { adminDb } from "@/src/lib/serverFirebase";
import { sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { buildSessionCatalog } from "@/src/lib/sessionCatalog";

export async function GET(request) {
  try {
    await requireDashboardSection(request, ["production"]);
    const db = adminDb();
    const [report, stays] = await Promise.all([
      db.collection(COLLECTIONS.ACCOUNTING_REPORTS).doc(PRODUCTION_REPORT_ID).get(),
      db.collection(COLLECTIONS.SEJOURS).select("name", "dates", "productionPlanId").get(),
    ]);
    const plans = report.data()?.production?.plans;
    const visiblePlans = Array.isArray(plans) ? plans.filter((plan) => !plan.removedFromProduction) : [];
    const catalogStays = stays.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    const linked = productionStaysByPlan(visiblePlans, catalogStays);
    const stayIds = new Set([...linked.values()].filter(Boolean).map((stay) => stay.id));
    const catalog = buildSessionCatalog(catalogStays);
    const sessions = catalog.filter((session) => stayIds.has(session.sejourId));

    const counts = await Promise.all(sessions.map(async (session) => {
      const bookings = await sessionFamilyBookings({ db, session, getCatalog: () => catalog }, {
        statuses: ["validated", "waitlist"], includeArchived: false, withMoney: true,
      });
      const totals = { validated: 0, waitlist: 0 };
      // Ventes des inscriptions validées : séjour et transport séparés, pour la production.
      const sales = { stay: 0, transport: 0, priced: 0, unpriced: 0, travelers: 0 };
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
        if (money.transport > 0) sales.travelers += reservationChildCount(booking);
      }
      sales.stay = Math.round(sales.stay * 100) / 100;
      sales.transport = Math.round(sales.transport * 100) / 100;
      return [session.id, { ...totals, sales }];
    }));
    return sessionJson({ counts: Object.fromEntries(counts) });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
