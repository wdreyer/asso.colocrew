import { createHash } from "node:crypto";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { DEFAULT_SALARY_GRID, computeSalary } from "@/src/lib/salaryGrid";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { readSessionContext, sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { isCurrentSessionContract, sessionContractEntries } from "@/src/lib/serverSessionAssignments";
import { assignmentSession, isDirectionAssignment } from "@/src/lib/sessionOperations";

const roleLabels = {
  ds: "Direction",
  dsa: "Direction adjointe",
  "as-sb": "Animation AS/SB",
  bafa: "Animation BAFA",
  stagiaire: "Animation stagiaire / sans diplôme",
  benevole: "Bénévolat",
};
const groupOrder = ["ds", "dsa", "direction", "as-sb", "bafa", "stagiaire", "animation", "benevole"];
const unclassified = [
  { id: "direction", label: "Direction · poste à choisir" },
  { id: "animation", label: "Animation · poste à choisir" },
  { id: "other", label: "Poste à choisir" },
];

function normalizeLabel(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function roleKey(contract, roles) {
  if (contract.roleKey) return roles.find((role) => role.id === contract.roleKey)?.id || "";
  const label = normalizeLabel(contract.role);
  const known = roles.find((role) => normalizeLabel(role.label) === label || normalizeLabel(role.id) === label);
  if (known) return known.id;
  if (isDirectionAssignment({ ...contract, archived: false })) {
    return /adjoint/.test(label) ? "dsa" : "ds";
  }
  return "";
}

function compareGroups(a, b) {
  const order = (id) => groupOrder.includes(id) ? groupOrder.indexOf(id) : groupOrder.length;
  return order(a.id) - order(b.id) || a.label.localeCompare(b.label, "fr");
}

function memberName(member) {
  return [member.firstName, member.lastName].filter(Boolean).join(" ").trim() || String(member.name || "").trim();
}

function gridFrom(snapshot) {
  const grid = new Map(DEFAULT_SALARY_GRID.map((row) => [row.id, row]));
  for (const entry of snapshot.docs) {
    const row = entry.data();
    grid.set(entry.id, {
      id: entry.id,
      label: row.label || grid.get(entry.id)?.label || "",
      isPrime: Boolean(row.isPrime),
      perStayNet: Number(row.perStayNet) || 0,
      perStayGross: Number(row.perStayGross) || 0,
    });
  }
  return [...grid.values()];
}

function checkWritableSession({ session, archived }) {
  if (archived) throw sessionError("Cette session est archivée.", 409);
  if (!session.days) throw sessionError("Renseignez les dates de la session avant d’affecter une personne.", 409);
}

export async function GET(request, { params }) {
  try {
    await requireDashboardSection(request, ["hr"]);
    const { sessionId } = await params;
    const db = adminDb();
    const context = await readSessionContext(db, sessionId);
    checkWritableSession(context);
    const [members, history, grid, assigned] = await Promise.all([
      db.collection(COLLECTIONS.STAFF_MEMBERS).select("firstName", "lastName", "name", "staffType", "active").get(),
      db.collection(COLLECTIONS.STAFF_CONTRACTS).select("memberId", "roleKey", "role", "startDate", "deleted", "archived", "status").get(),
      db.collection(COLLECTIONS.SALARY_GRID).select("label", "isPrime").get(),
      sessionContractEntries({ db, ...context }),
    ]);
    const roles = gridFrom(grid).filter((row) => !row.isPrime && row.label);
    const bookings = new Set(assigned.map((entry) => entry.get("memberId")));
    const latest = new Map();
    for (const entry of history.docs) {
      const contract = entry.data();
      if (!isCurrentSessionContract(contract, true)) continue;
      const key = roleKey(contract, roles);
      const date = String(contract.startDate || "");
      if (key && (!latest.has(contract.memberId) || date > latest.get(contract.memberId).date)) {
        latest.set(contract.memberId, { key, date });
      }
    }

    const namedRoles = roles.map(({ id, label }) => ({ id, label: Object.hasOwn(roleLabels, id) ? roleLabels[id] : label })).sort(compareGroups);
    const groups = new Map([...namedRoles, ...unclassified].map(({ id, label }) => [id, { id, label, people: [] }]));
    for (const entry of members.docs) {
      const member = entry.data();
      const name = memberName(member);
      if (member.active === false || !name || bookings.has(entry.id)) continue;
      const recentRole = latest.get(entry.id)?.key;
      const preferredRole = member.staffType === "benevole" ? "benevole" : recentRole;
      const direction = member.staffType === "directeur" && !["ds", "dsa"].includes(preferredRole);
      const fallback = member.staffType === "animateur" ? "animation" : "other";
      const choice = direction ? "" : preferredRole || "";
      const group = groups.get(direction ? "direction" : choice) || groups.get(fallback);
      group.people.push({ id: entry.id, name, roleKey: choice });
    }
    const available = [...groups.values()].filter((group) => group.people.length).sort(compareGroups);
    for (const group of available) group.people.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return sessionJson({ roles: namedRoles, groups: available });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}

export async function POST(request, { params }) {
  try {
    const actor = await requireDashboardSection(request, ["hr"]);
    const { sessionId } = await params;
    const { memberId, roleKey: requestedRole } = (await request.json().catch(() => null)) || {};
    if (typeof memberId !== "string" || !/^[^/\\]{1,180}$/.test(memberId) || [".", ".."].includes(memberId)
        || typeof requestedRole !== "string" || !/^[^/\\]{1,180}$/.test(requestedRole) || [".", ".."].includes(requestedRole)) {
      throw sessionError("Choisissez une personne et un poste.", 400);
    }

    const db = adminDb();
    const contracts = db.collection(COLLECTIONS.STAFF_CONTRACTS);
    const members = db.collection(COLLECTIONS.STAFF_MEMBERS);
    const memberRef = members.doc(memberId);
    const stableId = createHash("sha256").update(JSON.stringify([sessionId, memberId])).digest("hex");
    const assignmentRef = contracts.doc("assignment-" + stableId);

    const result = await db.runTransaction(async (transaction) => {
      const context = await readSessionContext(db, sessionId, transaction);
      checkWritableSession(context);
      const { session, place, getCatalog } = context;
      const [person, history, grid, previous] = await Promise.all([
        transaction.get(memberRef),
        transaction.get(contracts.where("memberId", "==", memberId)),
        transaction.get(db.collection(COLLECTIONS.SALARY_GRID)),
        transaction.get(assignmentRef),
      ]);
      const member = person.data() || {};
      const name = memberName(member);
      if (!person.exists || member.active === false || !name) throw sessionError("Cette personne n’est plus disponible.", 409);
      const rows = gridFrom(grid);
      const roles = rows.filter((row) => !row.isPrime && row.label);
      const role = roles.find((row) => row.id === requestedRole);
      if (!role) throw sessionError("Ce poste n’est plus disponible.", 400);

      const current = history.docs.filter((entry) => isCurrentSessionContract(entry.data()));
      const legacy = current.filter((entry) => !entry.get("sessionId") && entry.get("week") === session.week);
      let existing = current.find((entry) => entry.get("sessionId") === session.id);
      if (!existing && legacy.length) {
        const catalog = await getCatalog();
        existing = legacy.find((entry) => assignmentSession(entry.data(), catalog)?.id === session.id);
      }
      const direction = isDirectionAssignment({ roleKey: role.id, role: role.label });
      if (existing) {
        if (roleKey(existing.data(), roles) !== role.id) {
          throw sessionError("Cette personne est déjà affectée à la session sur un autre poste.", 409);
        }
        return { id: existing.id, name, direction };
      }

      const volunteer = role.id === "benevole";
      const prime = rows.find((row) => row.isPrime);
      const salary = computeSalary({ gridRow: role, nbDays: session.days });
      const ref = previous.exists ? contracts.doc() : assignmentRef;
      const now = new Date().toISOString();
      transaction.create(ref, {
        memberId,
        memberName: name,
        sessionId: session.id,
        sejourId: session.sejourId,
        stayName: session.sejourName,
        stayCode: session.sejourCode,
        season: session.season,
        week: session.week,
        place,
        startDate: session.startDate,
        endDate: session.endDate,
        roleKey: role.id,
        role: role.label,
        primeCount: 0,
        convoyagePrime: false,
        convoyagePrimeNet: 0,
        convoyagePrimeGross: 0,
        primeUnitNet: prime?.perStayNet || 0,
        primeUnitGross: prime?.perStayGross || 0,
        netSalary: volunteer ? 0 : salary.net,
        grossSalary: volunteer ? 0 : salary.gross,
        paidAmount: 0,
        outstandingAmount: volunteer ? 0 : salary.net,
        paymentValidated: volunteer,
        socialSectionDone: volunteer,
        socialSectionDoneAt: volunteer ? now : "",
        assignedAt: now,
        assignedBy: actor.uid,
      });
      const staffType = volunteer ? "benevole" : direction ? "directeur" : "";
      if (staffType && member.staffType !== staffType) transaction.update(memberRef, { staffType });
      return { id: ref.id, name, direction };
    });
    return sessionJson(result);
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
