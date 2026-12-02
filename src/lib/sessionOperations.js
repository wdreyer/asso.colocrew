
import { seasonOfDate } from "./seasonDate";

export const SESSION_BUDGET_ACCESS = "sessionBudget";
export const CHILD_DOCUMENT_ACCESS = "childDocuments";

export const MAX_SESSION_BUDGET_POSTS = 100;
export const isDirectionBudgetPost = (post) => post.paidBy !== "office";
export const budgetPostPayer = (post) => isDirectionBudgetPost(post) ? "direction" : "office";
export const budgetPostIdentity = (post) => budgetPostPayer(post) + "/" + String(post.label).trim().toLocaleLowerCase("fr");

export const SUGGESTED_BUDGET_POSTS = [
  "Activités", "Alimentation", "Pharmacie", "Transports sur place", "Matériel pédagogique", "Imprévus",
];

export const EXPENSE_STATUS = {
  submitted: { label: "À vérifier", tone: "warning" },
  validated: { label: "Validée", tone: "success" },
  rejected: { label: "À corriger", tone: "danger" },
  cancelled: { label: "Annulée", tone: "neutral" },
};

export const CHILD_DOCUMENT_TYPES = [
  { key: "ficheSanitaire", label: "Fiche sanitaire" },
  { key: "vaccins", label: "Carnet de vaccination" },
  { key: "ordonnances", label: "Ordonnance ou traitement" },
  { key: "identite", label: "Pièce d’identité" },
  { key: "aisanceAquatique", label: "Pass nautique ou test d’aisance aquatique" },
  { key: "charte", label: "Charte du participant" },
  { key: "assurance", label: "Attestation d’assurance" },
  { key: "conditionsVentes", label: "Conditions de vente signées" },
  { key: "ficheInscription", label: "Fiche d’inscription" },
  { key: "complementaireSante", label: "Attestation de complémentaire santé" },
  { key: "autre", label: "Autre document" },
];

export const SESSION_FILE_MAX = 4 * 1024 * 1024;
export const SESSION_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";

export function formatBudgetAmount(cents) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);
}

export function budgetSummary(posts, expenses) {
  const planned = new Map(posts.map((post) => [post.id, { ...post, spentCents: 0, pendingCents: 0 }]));
  for (const expense of expenses) {
    if (["rejected", "cancelled"].includes(expense.status)) continue;
    const post = planned.get(expense.postId);
    if (!post) continue;
    post.spentCents += expense.amountCents;
    if (expense.status === "submitted") post.pendingCents += expense.amountCents;
  }
  const lines = [...planned.values()].map((post) => ({ ...post, availableCents: post.amountCents - post.spentCents }));
  const total = lines.reduce((accumulator, post) => ({
    amountCents: accumulator.amountCents + post.amountCents,
    spentCents: accumulator.spentCents + post.spentCents,
    pendingCents: accumulator.pendingCents + post.pendingCents,
    availableCents: accumulator.availableCents + post.availableCents,
  }), { amountCents: 0, spentCents: 0, pendingCents: 0, availableCents: 0 });
  return { lines, total };
}

export function isDirectionAssignment(contract) {
  if (contract?.deleted || contract?.archived || ["cancelled", "deleted", "voided"].includes(contract?.status)) return false;
  const key = String(contract?.roleKey || "").trim().toLowerCase();
  if (key) return key === "ds" || key === "dsa";
  const label = String(contract?.role || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z]/g, "");
  return ["ds", "dsa", "directeur", "directrice", "directeurrice", "directeurdesejour", "directricedesejour",
    "adjointededirection", "adjointdirection", "adjointdedirection", "directeuradjoint", "directriceadjointe"].includes(label);
}

export function directionSession(contract, sessions) {
  return isDirectionAssignment(contract) ? assignmentSession(contract, sessions) : null;
}

export function assignmentSession(contract, sessions) {
  if (contract.sessionId) return sessions.find((session) => session.id === contract.sessionId) || null;

  // Older assignments identify one stay and one week within the season.
  const season = String(contract.season || "").match(/\d{4}/)?.[0] || seasonOfDate(contract.startDate);
  const stayCode = String(contract.stayCode || contract.stay || "").trim().toUpperCase();
  if (!season || !contract.week || (!contract.sejourId && !stayCode)) return null;
  const matches = sessions.filter((session) => session.season === season && session.week === contract.week
    && (contract.sejourId ? contract.sejourId === session.sejourId : stayCode === session.sejourCode)
    && contract.startDate && contract.endDate
    && contract.startDate <= session.endDate && contract.endDate >= session.startDate);
  return matches.length === 1 ? matches[0] : null;
}
