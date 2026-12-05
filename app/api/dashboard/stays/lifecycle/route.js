import { FieldValue } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { normalizeProductionPlan, amount } from "@/src/lib/productionBudget";
import { PRODUCTION_PLANS } from "@/src/lib/productionPlansStore";
import { getProductionPlan } from "@/src/lib/serverProductionPlans";
import { requireDashboardSection } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";
import { sessionError, sessionErrorResponse, sessionJson } from "@/src/lib/serverSessionAccess";
import { isDatedStaySession, stayDateKey, stayInOperations, stayVisibility } from "@/src/lib/stayLifecycle";
import { isUpcomingSession } from "@/src/lib/availability";
import { assignSessionIds } from "@/src/lib/sessionCatalog";

function validId(value) {
  return typeof value === "string" && /^[^/\\]{1,180}$/.test(value) && ![".", ".."].includes(value);
}

function publicationDates(plan, current) {
  const previous = new Map((current?.dates || []).map((date) => [stayDateKey(date.startDate), date]));
  const price = amount(plan.catalogPricePerChild) || amount(plan.pricePerChild);
  return plan.sessions.filter(isDatedStaySession).map((date) => ({
    ...previous.get(date.startDate),
    startDate: date.startDate + "T00:00:00.000Z",
    endDate: date.endDate + "T00:00:00.000Z",
    basePrice: price, priceMin: price, priceMax: price,
  }));
}

function assertSessionDates(dates, online = false) {
  const dated = (Array.isArray(dates) ? dates : []).filter(isDatedStaySession);
  if (!dated.length) throw sessionError("Ajoutez au moins une session avec une date de début et de fin.", 409);
  if (online && !dated.some(isUpcomingSession)) throw sessionError("Ajoutez une session à venir avant la mise en ligne.", 409);
  if (new Set(dated.map((date) => stayDateKey(date.startDate))).size !== dated.length) {
    throw sessionError("Deux sessions ont la même date de départ.", 409);
  }
}

function visibilityPatch(status, includeOperations) {
  return {
    status,
    isOnline: status === "online",
    archived: status === "archived",
    archivedAt: status === "archived" ? FieldValue.serverTimestamp() : FieldValue.delete(),
    ...(typeof includeOperations === "boolean" ? { operationsEnabled: includeOperations } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** Chaque plan a son document : la révision augmente à chaque écriture, pour détecter les modifications croisées. */
function writePlan(transaction, ref, plan, previous) {
  const next = { ...plan, revision: (Number(previous?.revision) || 0) + 1 };
  transaction.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp() });
  return next;
}

export async function PATCH(request) {
  try {
    const actor = await requireDashboardSection(request, ["stays", "production"]);
    const body = (await request.json().catch(() => null)) || {};
    const { action, stayId, planId, removeProduction, archiveStay, includeOperations } = body;
    const canProduce = actor.isAdmin || actor.sections.includes("production");
    if (["syncProduction", "archivePlan"].includes(action) || removeProduction === true) {
      if (!canProduce) throw sessionError("Le droit Production est nécessaire pour modifier le plan.", 403);
    }
    const db = adminDb();
    const stays = db.collection(COLLECTIONS.SEJOURS);
    const planDocs = db.collection(PRODUCTION_PLANS);

    if (action === "syncProduction" || action === "archivePlan") {
      const id = action === "archivePlan" ? planId : body.plan?.id;
      if (!validId(id)) throw sessionError("Plan de production introuvable.", 400);
      const online = action === "syncProduction" && body.publish === true;
      const prepare = action === "syncProduction" && !online && includeOperations === true;
      const newRef = stays.doc();

      const result = await db.runTransaction(async (transaction) => {
        const { ref: planRef, plan: existing } = await getProductionPlan(transaction, db, id);
        if (existing?.removedFromProduction) {
          if (action === "archivePlan") return {};
          throw sessionError("Ce plan a été retiré de Production. Actualisez la page.", 409);
        }
        let linkedSnapshot = validId(existing?.linkedStayId) ? await transaction.get(stays.doc(existing.linkedStayId)) : null;
        if (existing && !linkedSnapshot?.exists) {
          const { docs } = await transaction.get(stays.where("productionPlanId", "==", id).limit(2));
          if (docs.length > 1) throw sessionError("Plusieurs fiches sont liées à ce plan.", 409);
          linkedSnapshot = docs[0] || linkedSnapshot;
        }
        const linked = linkedSnapshot?.ref || null;
        if (action === "syncProduction" && existing && Number(body.plan?.revision) !== existing.revision) {
          throw sessionError("Ce plan vient d’être modifié par quelqu’un d’autre. Actualisez la page avant de synchroniser.", 409);
        }
        if (action === "archivePlan") {
          if (!existing) return {};
          writePlan(transaction, planRef, { ...existing, removedFromProduction: true }, existing);
          if (archiveStay === true && linkedSnapshot?.exists) transaction.update(linked, visibilityPatch("archived"));
          return {};
        }

        const ref = linked || newRef;
        const current = linkedSnapshot?.data();
        const plan = writePlan(transaction, planRef, normalizeProductionPlan({
          ...body.plan,
          linkedStayId: ref.id,
          planningStatus: online ? "validated" : (existing?.planningStatus || ""),
          removedFromProduction: online && removeProduction === true,
        }), existing);
        // Les sessions déjà sur la fiche gardent leur identifiant ; les nouvelles en reçoivent un.
        const dates = assignSessionIds(ref.id, publicationDates(plan, current));
        const status = current ? stayVisibility(current) : "draft";
        if (prepare && status === "archived") throw sessionError("Restaurez d’abord cette fiche.", 409);
        const operational = stayInOperations(current);
        if (online || prepare || operational || status === "online" || status === "offline") assertSessionDates(dates, online);
        // Keep the identifiers of dates already used by the operational and booking tools.
        if (current && (status !== "draft" || operational) && (current.dates || []).filter(isDatedStaySession)
          .some((date) => !dates.some((next) => stayDateKey(next.startDate) === stayDateKey(date.startDate)))) {
          throw sessionError("Une session de la fiche existante a été retirée du plan. Reportez ce changement dans la fiche séjour avant de synchroniser.", 409);
        }
        const price = amount(plan.catalogPricePerChild) || amount(plan.pricePerChild);
        const fields = {
          productionPlanId: id, stayCode: plan.stayCode || "", location: plan.location || "",
          ageGroups: plan.ageGroups,
          dates, basePrice: price, priceMin: price, priceMax: price, updatedAt: FieldValue.serverTimestamp(),
        };
        if (current) {
          transaction.update(ref, {
            ...fields, productionSnapshot: FieldValue.delete(),
            ...(prepare ? visibilityPatch(status, true) : {}),
            ...(online ? visibilityPatch("online", includeOperations !== false) : {}),
          });
        } else {
          const name = String(plan.name || "Nouveau séjour").trim() || "Nouveau séjour";
          const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
            .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || ref.id;
          transaction.set(ref, {
            ...fields, name, slug, heroSubtitle: [plan.days ? plan.days + " jours" : "", plan.location].filter(Boolean).join(" · "),
            heroImage: "", environment: plan.stayCode || "", stations: [{ name: "Sur Place", priceExtra: 0 }],
            summarySubsections: [], sections: [], createdAt: FieldValue.serverTimestamp(),
            status: online ? "online" : "draft", isOnline: online, archived: false,
            operationsEnabled: prepare || (online && includeOperations !== false),
          });
        }
        return { stayId: ref.id, plan };
      });
      return sessionJson({ ok: true, ...result });
    }

    if (!["publish", "offline", "archive", "restore", "operations"].includes(action) || !validId(stayId)) {
      throw sessionError("Action de publication invalide.", 400);
    }
    const ref = stays.doc(stayId);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw sessionError("Séjour introuvable.", 404);
      const stay = snapshot.data();
      const status = stayVisibility(stay);
      if (action === "operations") {
        if (typeof includeOperations !== "boolean") throw sessionError("Choisissez l’état de la préparation opérationnelle.", 400);
        if (status === "archived") throw sessionError("Restaurez d’abord cette fiche.", 409);
        if (includeOperations) assertSessionDates(stay.dates);
        transaction.update(ref, { operationsEnabled: includeOperations, updatedAt: FieldValue.serverTimestamp() });
        return;
      }
      const next = action === "archive" ? "archived" : action === "publish" ? "online"
        : status === "draft" || !stay.dates?.some(isDatedStaySession) ? "draft" : "offline";
      if (next === "online") assertSessionDates(stay.dates, true);
      if (action === "offline" && status === "archived") throw sessionError("Restaurez d’abord cette fiche.", 409);
      if (action === "publish" || (action === "archive" && removeProduction === true)) {
        const linked = await transaction.get(planDocs.where("linkedStayId", "==", stayId));
        const candidates = linked.docs.map((entry) => ({ ref: entry.ref, plan: { ...entry.data(), id: entry.id } }));
        if (validId(stay.productionPlanId) && !candidates.some((entry) => entry.plan.id === stay.productionPlanId)) {
          const keyed = await getProductionPlan(transaction, db, stay.productionPlanId);
          if (keyed.plan && !keyed.plan.linkedStayId) candidates.push(keyed);
        }
        for (const { ref: planRef, plan } of candidates) {
          writePlan(transaction, planRef, action === "publish" ? {
            ...plan,
            planningStatus: "validated",
            removedFromProduction: plan.removedFromProduction === true || removeProduction === true,
          } : { ...plan, removedFromProduction: true }, plan);
        }
      }
      const operational = next === "online" ? includeOperations !== false
        : action === "restore" ? false : undefined;
      transaction.update(ref, visibilityPatch(next, operational));
    });
    return sessionJson({ ok: true });
  } catch (error) {
    return sessionErrorResponse(error);
  }
}
