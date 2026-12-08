import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { effectiveDashboardSections } from "@/src/lib/dashboardAccess";
import { requireFirebaseUser } from "@/src/lib/serverAdminAuth";
import { adminBucket, adminDb } from "@/src/lib/serverFirebase";
import { buildSessionCatalog } from "@/src/lib/sessionCatalog";
import { assignmentSession, isDirectionAssignment } from "@/src/lib/sessionOperations";
import { sessionError } from "@/src/lib/serverSessionAccess";
import { EXPENSE_REPORT_ACCESS, maskIban } from "@/src/lib/expenseReports";

// Collections lues et écrites seulement par le serveur : aucune règle Firestore ne les ouvre aux comptes équipe.
export const EXPENSE_REPORTS = "expense_reports";
export const STAFF_BANK_DETAILS = "staff_bank_details";

/**
 * Qui appelle : `?espace=bureau` pour le dashboard (section « Fiches de frais » ou admin),
 * sinon l'espace équipe, où seul un compte équipe validé (lié à une fiche membre) agit.
 */
export async function requireExpenseActor(request) {
  const user = await requireFirebaseUser(request);
  const db = adminDb();
  const [admin, account] = await Promise.all([
    db.collection(COLLECTIONS.ADMINS).doc(user.uid).get(),
    db.collection(COLLECTIONS.STAFF_ACCOUNTS).doc(user.uid).get(),
  ]);
  const staff = account.data();
  const memberId = staff?.status === "approved" && staff.memberId ? staff.memberId : "";
  const office = new URL(request.url).searchParams.get("espace") === "bureau";
  if (office && !admin.exists && !effectiveDashboardSections(staff).includes(EXPENSE_REPORT_ACCESS)) {
    throw sessionError("Votre compte ne dispose pas de l’accès aux fiches de frais.", 403);
  }
  if (!office && !memberId) throw sessionError("Votre compte équipe n’est pas encore validé.", 403);
  const name = [staff?.firstName, staff?.lastName].filter(Boolean).join(" ") || user.name || user.email || "Bureau";
  return { db, uid: user.uid, memberId: office ? "" : memberId, office, name };
}

export async function loadSessionCatalog(db) {
  const snapshot = await db.collection(COLLECTIONS.SEJOURS)
    .select("name", "code", "stayCode", "productionSnapshot.plan.stayCode", "dates", "status", "archived", "isOnline", "operationsEnabled").get();
  return buildSessionCatalog(snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id })));
}

/** Sessions où le membre a un contrat, et celles qu'il dirige. */
export async function memberSessions(db, memberId) {
  const [contracts, catalog] = await Promise.all([
    db.collection(COLLECTIONS.STAFF_CONTRACTS).where("memberId", "==", memberId)
      .select("sessionId", "sejourId", "stayCode", "stay", "season", "week", "startDate", "endDate", "roleKey", "role", "deleted", "archived", "status").get(),
    loadSessionCatalog(db),
  ]);
  const all = new Map();
  const directed = new Set();
  for (const entry of contracts.docs) {
    const contract = entry.data();
    if (contract.deleted || ["cancelled", "deleted", "voided"].includes(contract.status)) continue;
    const session = assignmentSession(contract, catalog);
    if (!session) continue;
    all.set(session.id, session);
    if (isDirectionAssignment({ ...contract, archived: false })) directed.add(session.id);
  }
  return { all, directed, catalog };
}

const iso = (value) => value?.toDate?.().toISOString() || (typeof value === "string" ? value : null);

/** Fiche telle qu'envoyée au navigateur : jamais les chemins de stockage des justificatifs. */
export function displayReport(entry) {
  const data = entry.data();
  return {
    id: entry.id,
    memberId: data.memberId,
    memberName: data.memberName || "",
    sessionId: data.sessionId || "",
    sessionLabel: data.sessionLabel || "",
    season: data.season || "",
    title: data.title || "",
    status: data.status,
    needsDirection: Boolean(data.needsDirection),
    totalCents: data.totalCents || 0,
    lines: (data.lines || []).map(({ storagePath, contentType, ...line }) => ({ ...line, hasReceipt: Boolean(storagePath) })),
    history: data.history || [],
    paidMethod: data.paidMethod || "",
    paidDate: data.paidDate || "",
    paidReference: data.paidReference || "",
    createdAt: iso(data.createdAt),
    submittedAt: iso(data.submittedAt),
    updatedAt: iso(data.updatedAt),
  };
}

export function historyEntry(actor, action, note = "") {
  return { at: new Date().toISOString(), by: actor.name, action, ...(note ? { note } : {}) };
}

export function bankSummary(snapshot, full = false) {
  const bank = snapshot?.exists ? snapshot.data() : null;
  if (!bank?.iban) return { set: false };
  return full
    ? { set: true, holder: bank.holder || "", iban: bank.iban, bic: bank.bic || "" }
    : { set: true, holder: bank.holder || "", ibanMasked: maskIban(bank.iban), bic: bank.bic || "" };
}

export async function discardFiles(paths) {
  await Promise.all(paths.filter(Boolean).map((path) => adminBucket().file(path).delete({ ignoreNotFound: true }).catch((error) => {
    console.error("Nettoyage d’un justificatif de frais", error?.code || error?.name);
  })));
}
