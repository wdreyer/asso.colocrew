
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { effectiveDashboardSections } from "@/src/lib/dashboardAccess";
import { requireFirebaseUser } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { buildSessionCatalog } from "@/src/lib/sessionCatalog";
import { directionSession } from "@/src/lib/sessionOperations";

export function sessionError(message, status) {
  return Object.assign(new Error(message), { status });
}

export const privateSessionHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export function sessionJson(body, status = 200) {
  return Response.json(body, { status, headers: privateSessionHeaders });
}

export function sessionErrorResponse(error) {
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error("Erreur du service de session", error?.code || error?.name);
  return sessionJson({ error: status >= 500 ? "Le service est temporairement indisponible." : error.message }, status);
}

export async function readSessionContext(db, sessionId, transaction) {
  const read = (ref) => transaction ? transaction.get(ref) : ref.get();
  if (!/^.{1,180}__\d{4}-\d{2}-\d{2}$/.test(sessionId) || /[/\\]/.test(sessionId)) {
    throw sessionError("Session introuvable.", 404);
  }

  const collection = db.collection(COLLECTIONS.SEJOURS);
  const sejourId = sessionId.slice(0, -12);
  const stay = await read(collection.doc(sejourId));
  const session = stay.exists ? buildSessionCatalog([{ ...stay.data(), id: stay.id }]).find((item) => item.id === sessionId) : null;
  if (!session) throw sessionError("Session introuvable.", 404);

  const seasonRef = db.collection(COLLECTIONS.SEASONS).doc(session.season);
  const season = await read(seasonRef);
  const archived = !session.operational || season.data()?.status === "archived";

  let catalog = null;
  async function getCatalog() {
    catalog ||= read(collection.select("name", "code", "stayCode", "productionSnapshot.plan.stayCode", "dates", "status", "archived", "isOnline", "operationsEnabled"))
      .then(({ docs }) => buildSessionCatalog(docs.map((entry) => ({ ...entry.data(), id: entry.id }))));
    return catalog;
  }
  const location = stay.get("location") || stay.get("productionSnapshot.plan.location") || "";
  const place = String(location).split(",")[0].trim();
  return { session, getCatalog, archived, place, productionPlanId: stay.get("productionPlanId") };
}

export async function requireSessionAccess(request, sessionId, section) {
  const user = await requireFirebaseUser(request);
  const db = adminDb();
  const [admin, account] = await Promise.all([
    db.collection(COLLECTIONS.ADMINS).doc(user.uid).get(),
    db.collection(COLLECTIONS.STAFF_ACCOUNTS).doc(user.uid).get(),
  ]);

  const staff = account.data();
  const office = admin.exists || effectiveDashboardSections(staff).includes(section);
  const query = new URL(request.url).searchParams;
  const actor = { uid: user.uid, name: [staff?.firstName, staff?.lastName].filter(Boolean).join(" ") || user.name || user.email || "Bureau" };

  // Aperçu « vue direction » : le bureau lit la session exactement comme sa direction, sans rien modifier.
  if (query.get("apercu") === "direction") {
    if (!office) throw sessionError("Aperçu réservé au bureau.", 403);
    if (request.method !== "GET") throw sessionError("Aperçu de la vue direction : lecture seule.", 403);
    const context = await readSessionContext(db, sessionId);
    if (context.archived) throw sessionError("Cette session est archivée.", 403);
    return { db, ...context, office: false, direction: true, preview: true, actor };
  }

  const portal = query.get("espace") === "equipe";
  if ((!office || portal) && (staff?.status !== "approved" || !staff.memberId)) {
    throw sessionError("Votre compte ne dispose pas de cet accès.", 403);
  }

  const context = await readSessionContext(db, sessionId);
  const { session, getCatalog, archived } = context;
  let direction = false;
  if (!office || portal) {
    if (archived) throw sessionError("Cette session est archivée.", 403);
    const assignments = await db.collection(COLLECTIONS.STAFF_CONTRACTS).where("memberId", "==", staff.memberId)
      .select("sessionId", "sejourId", "stayCode", "stay", "season", "week", "startDate", "endDate", "roleKey", "role", "deleted", "archived", "status").get();
    const contracts = assignments.docs.map((entry) => entry.data());
    direction = contracts.some((contract) => directionSession(contract, [session])?.id === sessionId && contract.sessionId);
    if (!direction && contracts.some((contract) => !contract.sessionId)) {
      const sessions = await getCatalog();
      direction = contracts.some((contract) => directionSession(contract, sessions)?.id === sessionId);
    }
    if (!direction) throw sessionError("Cette session ne fait pas partie de vos affectations de direction.", 403);
  }

  return {
    db, ...context, office: office && !portal, direction, preview: false, actor,
  };
}
