/**
 * Fiches de frais : un membre de l'équipe avance des frais pour un séjour (ou hors séjour : convoyage,
 * préparation…), joint ses justificatifs, puis la direction donne son accord et le siège valide et
 * rembourse. Une fois validées, les lignes d'un séjour comptent dans son budget (session_budgets).
 */

export const EXPENSE_REPORT_ACCESS = "expenseReports";
export const EXPENSE_REPORTS_PATH = "/espace-equipe/frais";
export const MAX_REPORT_LINES = 60;

// `post` : poste de budget proposé par défaut au siège quand un poste porte ce nom.
export const EXPENSE_NATURES = [
  { key: "food", label: "Courses et alimentation", post: "Alimentation" },
  { key: "activities", label: "Activités et sorties", post: "Activités" },
  { key: "pharmacy", label: "Pharmacie", post: "Pharmacie" },
  { key: "equipment", label: "Matériel pédagogique", post: "Matériel pédagogique" },
  { key: "transport", label: "Train, bus, taxi", post: "Transports sur place" },
  { key: "fuel", label: "Carburant et péage", post: "Transports sur place" },
  { key: "meal", label: "Repas en déplacement", post: "" },
  { key: "lodging", label: "Hébergement", post: "Hébergement" },
  { key: "other", label: "Autre", post: "Imprévus" },
];
export const natureLabel = (key) => EXPENSE_NATURES.find((nature) => nature.key === key)?.label || "Autre";

export const REPORT_STATUS = {
  draft: { label: "Brouillon", tone: "neutral", hint: "Ajoutez vos dépenses puis envoyez la fiche." },
  submitted: { label: "Accord direction attendu", tone: "warning", hint: "La direction du séjour doit donner son accord." },
  direction_approved: { label: "Validation siège attendue", tone: "info", hint: "Le siège vérifie la fiche avant le remboursement." },
  rejected: { label: "À corriger", tone: "danger", hint: "Corrigez la fiche puis renvoyez-la." },
  approved: { label: "Validée · à rembourser", tone: "pink", hint: "Le siège va effectuer le remboursement." },
  paid: { label: "Remboursée", tone: "success", hint: "Le remboursement a été effectué." },
};

// Statuts où le membre peut encore modifier sa fiche.
export const EDITABLE_REPORT = new Set(["draft", "rejected"]);
// Statuts où le siège peut valider la fiche (il peut passer outre l'accord de la direction).
export const OFFICE_REVIEWABLE = new Set(["submitted", "direction_approved"]);

export const PAYMENT_METHODS = { transfer: "Virement", cheque: "Chèque", cash: "Espèces" };

export function reportTotal(lines) {
  return (lines || []).reduce((sum, line) => sum + (Number(line.amountCents) || 0), 0);
}

/** "FR76 3000 6000 0112 3456 7890 189" → "FR7630006000011234567890189", sans espaces ni minuscules. */
export function normalizeIban(value) {
  return String(value || "").replace(/[\s-]/g, "").toUpperCase();
}

/** Contrôle ISO 13616 (modulo 97). */
export function isValidIban(value) {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

export function formatIban(value) {
  return normalizeIban(value).replace(/(.{4})/g, "$1 ").trim();
}

export function maskIban(value) {
  const iban = normalizeIban(value);
  return iban ? iban.slice(0, 4) + " •••• •••• " + iban.slice(-4) : "";
}
