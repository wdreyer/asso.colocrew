
import { CHILD_DOCUMENT_ACCESS, SESSION_BUDGET_ACCESS } from "./sessionOperations";

export const SESSION_DASHBOARD_PATH = "/dashboard/sessions";

export const SESSION_DASHBOARD_TABS = [
  { key: "", label: "Récapitulatif" },
  { key: "equipe", label: "Équipe", section: "hr" },
  { key: "deroule", label: "Déroulé", section: "dayPlans" },
  { key: "budget", label: "Budget", section: SESSION_BUDGET_ACCESS },
  { key: "transport", label: "Transport", section: SESSION_BUDGET_ACCESS },
  { key: "pieces", label: "Pièces des enfants", section: CHILD_DOCUMENT_ACCESS },
  { key: "convoyages", label: "Convoyages", section: "transport" },
];

export const SESSION_DASHBOARD_SECTIONS = SESSION_DASHBOARD_TABS.map((tab) => tab.section).filter(Boolean);

/** Aperçu « vue direction » d'une session : l'espace équipe de sa direction, en lecture seule. */
export const DIRECTION_PREVIEW_SECTIONS = [SESSION_BUDGET_ACCESS, CHILD_DOCUMENT_ACCESS, "dayPlans"];

export function directionPreviewHref(sessionId) {
  return "/espace-equipe/apercu-direction/" + encodeURIComponent(sessionId);
}

export function sessionDashboardHref(sessionId, tab = "") {
  return SESSION_DASHBOARD_PATH + "/" + encodeURIComponent(sessionId) + (tab ? "/" + tab : "");
}

export function sessionBudgetHref(sessionId, { edit = false, assignmentId = "" } = {}) {
  const path = sessionDashboardHref(sessionId, "budget");
  if (!edit && !assignmentId) return path;
  return path + "?repartir=1" + (assignmentId ? "&direction=" + encodeURIComponent(assignmentId) : "");
}

export function operationalSessionStatus(session, today, archived = false) {
  if (archived) return { label: "Archivé", tone: "neutral" };
  if ((session.endDate || session.startDate) < today) return { label: "Terminé", tone: "neutral" };
  if (session.startDate <= today) return { label: "En cours", tone: "success" };
  return { label: "À venir", tone: "pink" };
}
