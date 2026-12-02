
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { assignmentSession } from "@/src/lib/sessionOperations";

export function isCurrentSessionContract(contract, includeArchived = false) {
  return Boolean(contract.memberId && !contract.deleted && (includeArchived || !contract.archived)
    && !["cancelled", "deleted", "voided"].includes(contract.status));
}

export async function sessionContractEntries(access) {
  const { db, session, getCatalog, archived } = access;
  const contracts = db.collection(COLLECTIONS.STAFF_CONTRACTS);
  const fields = ["sessionId", "memberId", "memberName", "roleKey", "role", "deleted", "archived", "status",
    "startDate", "endDate", "stay", "stayCode", "sejourId", "week", "season"];
  const [matched, legacy] = await Promise.all([
    contracts.where("sessionId", "==", session.id).select(...fields).get(),
    contracts.where("week", "==", session.week).select(...fields).get(),
  ]);
  const candidates = matched.docs.concat(legacy.docs.filter((entry) => !entry.data().sessionId));
  const results = await Promise.all(candidates.map(async (entry) => {
    const contract = entry.data();
    if (!isCurrentSessionContract(contract, archived)) return null;
    const sessions = contract.sessionId ? [session] : await getCatalog();
    return assignmentSession(contract, sessions)?.id === session.id ? entry : null;
  }));
  return results.filter(Boolean);
}
