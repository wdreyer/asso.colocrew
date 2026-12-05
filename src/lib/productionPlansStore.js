import { COLLECTIONS } from "./firebaseCollections";
import { PRODUCTION_REPORT_ID } from "./productionBudget";

/**
 * Plans de production : un document par plan dans `production_plans/{planId}`, pour que deux personnes
 * qui travaillent sur deux séjours différents n'écrasent jamais le travail de l'autre.
 *
 * Avant 2027, tous les plans tenaient dans `accounting_reports/colocrew-2026` (champ `production.plans`).
 * Tant que ce document ne porte pas `production.plansMigratedAt`, les plans qui n'ont pas encore leur
 * document sont repris de là, en lecture seule.
 */

export const PRODUCTION_PLANS = COLLECTIONS.PRODUCTION_PLANS;
export const LEGACY_PRODUCTION_DOC = { collection: COLLECTIONS.ACCOUNTING_REPORTS, id: PRODUCTION_REPORT_ID };

/** Champs techniques retirés avant d'afficher ou de comparer un plan. */
export function planFromDocument(id, data) {
  const { updatedAt: _updatedAt, ...plan } = data || {};
  return { ...plan, id: String(plan.id || id), revision: Number(plan.revision) || 0 };
}

/** Plans enregistrés, puis anciens plans pas encore migrés. */
export function mergeLegacyPlans(plans, legacyProduction) {
  if (!legacyProduction || legacyProduction.plansMigratedAt) return plans;
  const known = new Set(plans.map((plan) => plan.id));
  const legacy = (Array.isArray(legacyProduction.plans) ? legacyProduction.plans : [])
    .filter((plan) => plan?.id && !known.has(String(plan.id)))
    .map((plan) => planFromDocument(plan.id, { ...plan, revision: 0 }));
  return [...plans, ...legacy];
}

/** Comparaison du contenu d'un plan, sans sa révision. */
export function planFingerprint(plan) {
  const { revision: _revision, ...content } = plan || {};
  return JSON.stringify(content);
}
