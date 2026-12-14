/**
 * Lignes du budget d'une session, comme un tableau : un poste, son total, et la part de la direction
 * (en pourcentage ou en euros) ; le siège prend le reste.
 *
 * Une ligne issue du plan de Production suit son calcul (`auto`) : 4 € par enfant × 32 enfants, etc.
 * Chaque ligne porte deux postes de dépense (siège et direction) : les dépenses restent rattachées
 * à un poste, comme avant, et le payeur d'un poste ne change jamais.
 *
 * Plain JavaScript : utilisable côté serveur comme dans le navigateur.
 */

export const MAX_BUDGET_ROWS = 50;

const clampPercent = (value) => Math.min(Math.max(Number(value) || 0, 0), 100);

/** Part de la direction pour un total donné ; le siège a toujours le reste. */
export function directionShareCents(totalCents, split) {
  const total = Math.max(Math.round(Number(totalCents) || 0), 0);
  if (split?.kind === "amount") return Math.min(Math.max(Math.round(Number(split.cents) || 0), 0), total);
  return Math.round((total * clampPercent(split?.value)) / 100);
}

export function normalizeSplit(split) {
  if (split?.kind === "amount") return { kind: "amount", cents: Math.max(Math.round(Number(split.cents) || 0), 0) };
  return { kind: "percent", value: Math.round(clampPercent(split?.value) * 100) / 100 };
}

/** Pourcentage affiché pour la direction, quel que soit le mode de saisie. */
export function directionPercent(row) {
  if (row.split?.kind !== "amount") return clampPercent(row.split?.value);
  return row.totalCents > 0 ? Math.round((row.directionCents / row.totalCents) * 10000) / 100 : 0;
}

export const rowName = (label) => String(label || "").trim().toLocaleLowerCase("fr");

/** Les deux postes de dépense d'une ligne : siège puis direction. */
export function postsFromRows(rows) {
  return rows.flatMap((row) => {
    const base = { label: row.label, rowId: row.id, ...(row.productionKey ? { productionKey: row.productionKey } : {}) };
    return [
      { id: row.officePostId, ...base, paidBy: "office", amountCents: row.officeCents },
      { id: row.directionPostId, ...base, paidBy: "direction", amountCents: row.directionCents },
    ];
  });
}

/** Forme enregistrée d'une ligne (sans les montants calculés). */
export function storedRow(row) {
  return {
    id: row.id,
    label: row.label,
    ...(row.productionKey ? { productionKey: row.productionKey } : {}),
    auto: Boolean(row.auto),
    totalCents: row.totalCents,
    split: normalizeSplit(row.split),
    officePostId: row.officePostId,
    directionPostId: row.directionPostId,
  };
}

/** Complète une ligne avec ses montants : total (calcul du plan ou saisi), direction, siège. */
export function resolveRow(row, line) {
  const auto = Boolean(row.auto && line);
  const totalCents = auto ? line.cents : Math.max(Math.round(Number(row.totalCents) || 0), 0);
  const directionCents = directionShareCents(totalCents, row.split);
  return {
    ...row,
    split: normalizeSplit(row.split),
    auto,
    totalCents,
    directionCents,
    officeCents: totalCents - directionCents,
    formula: line?.formula || "",
    planCents: line ? line.cents : null,
  };
}

/** Totaux d'une liste de lignes résolues. */
export function rowsTotals(rows) {
  return rows.reduce((sum, row) => ({
    totalCents: sum.totalCents + row.totalCents,
    directionCents: sum.directionCents + row.directionCents,
    officeCents: sum.officeCents + row.officeCents,
  }), { totalCents: 0, directionCents: 0, officeCents: 0 });
}

/** Clé canonique d'une valeur JSON, indépendante de l'ordre des champs. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).filter((key) => value[key] !== undefined).sort()
      .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value ?? null);
}
