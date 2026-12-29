"use client";

import { Fragment, useMemo, useRef, useState, useEffect } from "react";
import { collection, doc, getDoc, getDocs, runTransaction, serverTimestamp } from "firebase/firestore";
import { useRouter } from "next/navigation";
import { db } from "@/src/lib/firebase";
import { useAuth } from "@/src/contexts/AuthContext";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { WINTER_SCHOOL_HOLIDAYS_2027 } from "@/src/lib/schoolHolidays";
import { SESSION_DASHBOARD_SECTIONS } from "@/src/lib/dashboardSessions";
import { isDatedStaySession, stayInOperations, stayVisibility } from "@/src/lib/stayLifecycle";
import { useSessionCatalog } from "@/src/lib/sessions";
import { mergeLegacyPlans, planFingerprint, planFromDocument } from "@/src/lib/productionPlansStore";
import { productionPlanIsValidated, productionStaysByPlan, productionStayType, PRODUCTION_STAY_TYPES } from "@/src/lib/productionPlanning";
import { Badge, EmptyState } from "@/src/components/espace/ui";
import ProductionSeasonTable from "./ProductionSeasonTable";
import ProductionStayTracking from "./ProductionStayTracking";
import ProductionStaySummary from "./ProductionStaySummary";
import StayLifecycleDialog, { changeStayLifecycle } from "./StayLifecycleDialog";
import {
  PRODUCTION_REPORT_ID, PRODUCTION_UNITS, PRODUCTION_PAYERS, DEFAULT_PRODUCTION_EXPENSES,
  amount, currency, deepClone, daysBetween, addDays,
  normalizeProductionExpense, normalizeProductionPlan, computeProduction, computeProductionSession,
  productionScenarios, sessionChildCount, normalizeAnimatorThresholds, suggestedAnimatorThresholds,
} from "@/src/lib/productionBudget";

const DAY_WIDTH = 28;
const LABEL_WIDTH = 170;


const DEFAULT_PRODUCTION = {
  selectedPlanId: "",
  plans: [],
};

// Le plan ouvert est un choix d'écran, propre à chaque personne.
const SELECTED_PLAN_KEY = "colocrew.production.selectedPlanId";

const PRICE_TIERS = [
  { key: "low", label: "Prix bas", rate: 0.05 },
  { key: "mid", label: "Prix moyen", rate: 0.12 },
  { key: "high", label: "Prix haut", rate: 0.2 },
];

const SEASONS = ["Hiver", "Été"];
const AGE_GROUP_OPTIONS = ["6-8 ans", "9-11 ans", "12-14 ans", "15-17 ans"];
const WEEKDAY_LETTERS_MON_FIRST = ["L", "M", "M", "J", "V", "S", "D"];

/** Paliers d'animation : « jusqu'à N enfants → X animateurs ». Au-delà du dernier palier, on garde le dernier. */
function AnimatorThresholds({ thresholds, onChange }) {
  const rows = Array.isArray(thresholds) ? thresholds : [];
  const update = (index, patch) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const add = () => {
    const last = normalizeAnimatorThresholds(rows).at(-1);
    onChange([...rows, last ? { upTo: last.upTo + 8, animators: last.animators + 1 } : { upTo: 8, animators: 1 }]);
  };
  const ordered = normalizeAnimatorThresholds(rows);
  return (
    <div className="psheet-thresholds">
      {rows.map((row, index) => (
        <div className="psheet-threshold" key={index}>
          <span>Jusqu’à</span>
          <input type="number" inputMode="numeric" min={1} step={1} className="psheet-input psheet-number" aria-label={`Palier ${index + 1} : nombre d’enfants`}
            value={row.upTo || ""} onChange={(event) => update(index, { upTo: Math.round(amount(event.target.value)) })} />
          <span>enfants →</span>
          <input type="number" inputMode="numeric" min={0} step={1} className="psheet-input psheet-number" aria-label={`Palier ${index + 1} : nombre d’animateurs`}
            value={row.animators || row.animators === 0 ? row.animators : ""} onChange={(event) => update(index, { animators: Math.round(amount(event.target.value)) })} />
          <span>animateur{row.animators > 1 ? "s" : ""}</span>
          <button type="button" className="psheet-remove" onClick={() => onChange(rows.filter((_, i) => i !== index))} aria-label={`Retirer le palier ${index + 1}`}>×</button>
        </div>
      ))}
      <div className="psheet-threshold-foot">
        <button type="button" className="dash-btn dash-btn-secondary" onClick={add} disabled={rows.length >= 20}>+ Palier</button>
        <small>
          {ordered.length
            ? `Au-delà de ${ordered.at(-1).upTo} enfants : ${ordered.at(-1).animators} animateur${ordered.at(-1).animators > 1 ? "s" : ""}.`
            : "Ajoutez au moins un palier, sinon le nombre saisi en mode « nombre » s’applique."}
        </small>
      </div>
    </div>
  );
}

function formatFr(dateStr) {
  if (!dateStr) return "-";
  const [year, month, day] = String(dateStr).slice(0, 10).split("-");
  return `${day}/${month}`;
}

function sessionsRange(sessions) {
  const valid = (Array.isArray(sessions) ? sessions : []).filter(isDatedStaySession);
  if (!valid.length) return { openDate: "", closeDate: "" };
  const starts = valid.map((session) => session.startDate).sort();
  const ends = valid.map((session) => session.endDate).sort();
  return { openDate: starts[0], closeDate: ends[ends.length - 1] };
}

function seasonOf(dateStr) {
  const date = new Date(dateStr);
  const month = date.getMonth() + 1;
  return (month <= 3 || month >= 10) ? "Hiver" : "Été";
}

function comparableExpenseLabel(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

const CATEGORY_COLORS = ["#f97316", "#10b981", "#6366f1", "#b8336a", "#0ea5e9", "#a855f7"];

function categoryColor(label) {
  let hash = 0;
  const text = String(label || "");
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % CATEGORY_COLORS.length;
  }
  return CATEGORY_COLORS[Math.abs(hash)];
}

function findBreakEvenChildren(plan, maxSearch = 200) {
  for (let count = 1; count <= maxSearch; count += 1) {
    if (computeProduction(plan, { childCount: count }).margin >= 0) return count;
  }
  return null;
}

function publicPriceFor(plan) {
  return amount(plan.catalogPricePerChild) || amount(plan.pricePerChild);
}

function priceForMargin(computed, marginRate) {
  return computed.childCount > 0
    ? Math.ceil(((computed.totalExpenses * (1 + marginRate)) / computed.childCount) * 100) / 100
    : 0;
}

function timelineEntriesFor(plans) {
  return plans.flatMap((plan) => plan.sessions
    .map((session, index) => ({
      session,
      index,
      key: `${plan.id}-${index}`,
      planId: plan.id,
      planName: plan.name || "Séjour",
      color: plan.color || categoryColor(plan.name || plan.id),
      label: `S${index + 1}`,
      startDate: session.startDate,
      endDate: session.endDate,
      season: session.startDate ? seasonOf(session.startDate) : "",
    })).filter(({ session }) => isDatedStaySession(session)));
}

function dayInfo(dateStr) {
  const date = new Date(dateStr);
  const jsDay = date.getDay();
  const mondayIndex = jsDay === 0 ? 6 : jsDay - 1;
  return {
    date: dateStr,
    letter: WEEKDAY_LETTERS_MON_FIRST[mondayIndex],
    dayNumber: date.getDate(),
    isWeekend: mondayIndex >= 5,
    monthKey: `${date.getFullYear()}-${date.getMonth()}`,
    monthLabel: date.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }),
  };
}

function daysRangeFor(minDate, maxDate) {
  const days = [];
  let cursor = minDate;
  let guard = 0;
  while (cursor <= maxDate && guard < 400) {
    days.push(dayInfo(cursor));
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return days;
}

function monthGroupsFor(days) {
  const groups = [];
  days.forEach((day) => {
    const last = groups[groups.length - 1];
    if (last && last.key === day.monthKey) {
      last.count += 1;
    } else {
      groups.push({ key: day.monthKey, label: day.monthLabel, count: 1 });
    }
  });
  return groups;
}

function dayIndexOf(days, dateStr) {
  return days.findIndex((day) => day.date === dateStr);
}

function planRowsFor(seasonEntries, plans) {
  const byPlan = new Map();
  seasonEntries.forEach((entry) => {
    const list = byPlan.get(entry.planId) || [];
    list.push(entry);
    byPlan.set(entry.planId, list);
  });
  return [...byPlan.entries()]
    .map(([planId, planSessions]) => {
      const plan = plans.find((item) => item.id === planId);
      return {
        planId,
        plan,
        planName: plan?.name || planSessions[0].planName,
        color: plan?.color || planSessions[0].color,
        sessions: [...planSessions].sort((a, b) => a.startDate.localeCompare(b.startDate)),
      };
    })
    .sort((a, b) => a.sessions[0].startDate.localeCompare(b.sessions[0].startDate));
}

function seasonGroupsFor(plans) {
  const entries = timelineEntriesFor(plans);
  return SEASONS.map((season) => {
    const seasonEntries = entries.filter((entry) => entry.season === season);
    if (!seasonEntries.length) return { season, rows: [], days: [], months: [], holidayZones: [], rangeLabel: "" };
    const starts = seasonEntries.map((entry) => entry.startDate).sort();
    const ends = seasonEntries.map((entry) => entry.endDate).sort();
    const holidayZones = season === "Hiver" ? WINTER_SCHOOL_HOLIDAYS_2027 : [];
    const rangeStarts = [...starts, ...holidayZones.map((zone) => zone.startDate)].sort();
    const rangeEnds = [...ends, ...holidayZones.map((zone) => zone.endDate)].sort();
    const rawMin = rangeStarts[0];
    const rawMax = rangeEnds[rangeEnds.length - 1];
    const days = daysRangeFor(rawMin, rawMax);
    const months = monthGroupsFor(days);
    const rows = planRowsFor(seasonEntries, plans);
    return { season, rows, days, months, holidayZones, rangeLabel: `${formatFr(rawMin)} → ${formatFr(rawMax)}` };
  });
}

function ProductionStayTable({ title, rows, onUpdate, onOpen, onDelete }) {
  return (
    <div className="production-season-card">
      <div className="production-season-head">
        <h3>{title}</h3>
        <span>{rows.length} séjour{rows.length > 1 ? "s" : ""}</span>
      </div>
      {!rows.length ? (
        <p className="dash-muted">Aucune simulation pour l'instant.</p>
      ) : (
        <div className="production-table-wrap">
          <table className="production-mini-table production-summary-table">
            <thead>
              <tr>
                <th>Couleur</th>
                <th>Séjour</th>
                <th>Lieu</th>
                <th>Âges</th>
                <th>Semaines</th>
                <th>Dates</th>
                <th>Enfants</th>
                <th>Prix séjour / enfant</th>
                <th>Recettes séjour</th>
                <th>Dépenses séjour</th>
                <th>Marge séjour</th>
                <th>Taux</th>
                <th>Statut</th>
                <th></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ plan, sessions: planSessions }) => {
                const sessionCount = planSessions.length;
                const sessionComputations = planSessions.map(({ session, index }) => ({
                  session, index,
                  computed: computeProductionSession(plan, session),
                }));
                const totals = sessionComputations.reduce((sum, { computed }) => ({
                  revenue: sum.revenue + computed.revenue,
                  expenses: sum.expenses + computed.totalExpenses,
                  children: sum.children + computed.childCount,
                }), { revenue: 0, expenses: 0, children: 0 });
                const { revenue: totalRevenue, expenses: totalExpenses, children: totalChildren } = totals;
                const totalMargin = totalRevenue - totalExpenses;
                const totalMarginRate = totalRevenue > 0 ? (totalMargin / totalRevenue) * 100 : 0;
                return (
                  <Fragment key={plan.id}>
                    <tr className="production-plan-summary-row">
                      <td>
                        <input
                          type="color"
                          className="production-color-input"
                          value={plan.color || categoryColor(plan.name || plan.id)}
                          onChange={(event) => onUpdate(plan.id, { color: event.target.value })}
                          title="Couleur de ce séjour dans le calendrier"
                        />
                      </td>
                      <td><button type="button" className="production-link-button" onClick={() => onOpen(plan.id)}>{plan.name || "Sans nom"}</button></td>
                      <td>{plan.location || "-"}</td>
                      <td>{(plan.ageGroups || []).join(", ") || "-"}</td>
                      <td>{planSessions.length}</td>
                      <td className="production-summary-parent-empty">—</td>
                      <td><strong>{totalChildren}</strong><small className="production-budget-context">total sur {sessionCount} séjour{sessionCount > 1 ? "s" : ""}</small></td>
                      <td>{currency(plan.pricePerChild)}</td>
                      <td><strong>{currency(totalRevenue)}</strong><small className="production-budget-context">somme des {sessionCount} séjour{sessionCount > 1 ? "s" : ""}</small></td>
                      <td><strong>{currency(totalExpenses)}</strong><small className="production-budget-context">somme des {sessionCount} séjour{sessionCount > 1 ? "s" : ""}</small></td>
                      <td className={totalMargin >= 0 ? "production-margin-positive" : "production-margin-negative"}><strong>{currency(totalMargin)}</strong><small className="production-budget-context">marge cumulée</small></td>
                      <td>{totalMarginRate.toFixed(1)} %</td>
                      <td>{plan.linkedStayId ? "Fiche liée" : "Production"}</td>
                      <td><button type="button" className="dash-btn dash-btn-secondary" onClick={() => onOpen(plan.id)}>Ouvrir</button></td>
                      <td><button type="button" className="accounting-table-remove" onClick={() => onDelete(plan.id)}>Supprimer</button></td>
                    </tr>
                    {sessionComputations.map(({ session, computed: sessionComputed, index: sessionIndex }) => (
                      <tr className="production-plan-session-row" key={`${plan.id}-session-${sessionIndex}`}>
                        <td><span className="production-session-branch">↳</span></td>
                        <td>
                          <span className="production-session-budget-label">
                            <strong>S{sessionIndex + 1}</strong>
                            <small>{session.startDate ? seasonOf(session.startDate) : "À dater"}</small>
                          </span>
                        </td>
                        <td>{plan.location || "-"}</td>
                        <td>—</td>
                        <td>1</td>
                        <td>{session.startDate ? formatFr(session.startDate) : "-"} → {session.endDate ? formatFr(session.endDate) : "-"}</td>
                        <td>{sessionComputed.childCount}</td>
                        <td>{currency(plan.pricePerChild)}</td>
                        <td>{currency(sessionComputed.revenue)}</td>
                        <td>{currency(sessionComputed.totalExpenses)}</td>
                        <td className={sessionComputed.margin >= 0 ? "production-margin-positive" : "production-margin-negative"}>{currency(sessionComputed.margin)}</td>
                        <td>{sessionComputed.marginRate.toFixed(1)} %</td>
                        <td>{session.sourceQuote ? `Devis ${session.sourceQuote}` : "Budget unitaire"}</td>
                        <td></td>
                        <td></td>
                      </tr>
                    ))}
                  </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </div>
  );
}

export default function ProductionSejours() {
  const router = useRouter();
  const { isAdmin, sections } = useAuth();
  const [production, setProduction] = useState(() => deepClone(DEFAULT_PRODUCTION));
  const [status, setStatus] = useState("");
  const [creatingStay, setCreatingStay] = useState(false);
  const [lifecycle, setLifecycle] = useState(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("ideas");
  const [returnView, setReturnView] = useState("ideas");
  const [period, setPeriod] = useState("");
  // Un séjour validé s’ouvre sur sa fiche en lecture ; « Modifier le plan » passe en tableur.
  const [editingPlan, setEditingPlan] = useState(false);

  // Dernière version enregistrée de chaque plan : seuls les plans modifiés sont réécrits, et une
  // révision plus récente en base signale qu'une autre personne a modifié le même plan entre-temps.
  const savedPlans = useRef(new Map());
  const markSaved = (plan) => {
    const normalized = normalizeProductionPlan(plan);
    savedPlans.current.set(normalized.id, { fingerprint: planFingerprint(normalized), revision: Number(plan.revision) || 0 });
  };

  useEffect(() => {
    async function load() {
      try {
        const [snapshot, legacy] = await Promise.all([
          getDocs(collection(db, COLLECTIONS.PRODUCTION_PLANS)),
          getDoc(doc(db, COLLECTIONS.ACCOUNTING_REPORTS, PRODUCTION_REPORT_ID)),
        ]);
        const loaded = mergeLegacyPlans(
          snapshot.docs.map((entry) => planFromDocument(entry.id, entry.data())),
          legacy.exists() ? legacy.data()?.production : null,
        );
        loaded.forEach(markSaved);
        let selected = "";
        try { selected = window.localStorage.getItem(SELECTED_PLAN_KEY) || ""; } catch { /* navigation privée */ }
        setProduction({ selectedPlanId: selected, plans: loaded });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const plans = useMemo(
    () => (Array.isArray(production.plans) ? production.plans : []).filter((plan) => !plan.removedFromProduction).map(normalizeProductionPlan),
    [production.plans],
  );
  const selectedPlanId = plans.find((plan) => plan.id === production.selectedPlanId)?.id || plans[0]?.id || "";
  useEffect(() => {
    try { if (selectedPlanId) window.localStorage.setItem(SELECTED_PLAN_KEY, selectedPlanId); } catch { /* navigation privée */ }
  }, [selectedPlanId]);
  const selectedIndex = Math.max(plans.findIndex((plan) => plan.id === selectedPlanId), 0);
  const selectedPlan = plans.length ? (plans[selectedIndex] || plans[0]) : null;
  const sessions = selectedPlan?.sessions || [];
  const catalog = useSessionCatalog();
  const staysByPlan = useMemo(() => productionStaysByPlan(plans, catalog.sejours), [plans, catalog.sejours]);
  const linkedStay = staysByPlan.get(selectedPlanId);
  const linkedVisibility = stayVisibility(linkedStay);
  const inOperations = stayInOperations(linkedStay);
  const linkedStayId = linkedStay?.id || selectedPlan?.linkedStayId;
  const selectedIsValidated = selectedPlan && productionPlanIsValidated(selectedPlan, linkedStay);
  const { openDate, closeDate } = sessionsRange(sessions);
  const computed = selectedPlan ? computeProductionSession(selectedPlan, sessions[0]) : null;
  // Chiffres de chaque session, et du séjour entier (toutes sessions).
  const sessionResults = useMemo(() => (selectedPlan ? sessions.map((session) => computeProductionSession(selectedPlan, session)) : []), [selectedPlan, sessions]);
  const planTotals = sessionResults.reduce((sum, result) => ({
    children: sum.children + result.childCount,
    revenue: sum.revenue + result.revenue,
    expenses: sum.expenses + result.totalExpenses,
    office: sum.office + result.officeExpenses,
    direction: sum.direction + result.directionExpenses,
    margin: sum.margin + result.margin,
  }), { children: 0, revenue: 0, expenses: 0, office: 0, direction: 0, margin: 0 });
  const planDirty = Boolean(selectedPlan) && savedPlans.current.get(selectedPlan.id)?.fingerprint !== planFingerprint(selectedPlan);

  const simulatedDirectorNet = selectedPlan ? amount(selectedPlan.directorCount) * amount(selectedPlan.directorNetDay) * amount(selectedPlan.days) : 0;
  const simulatedAnimatorNet = selectedPlan ? computed.animatorCount * amount(selectedPlan.animatorNetDay) * amount(selectedPlan.days) : 0;
  const breakEvenChildren = useMemo(() => (selectedPlan ? findBreakEvenChildren(selectedPlan) : null), [selectedPlan]);
  const scenarios = useMemo(() => (selectedPlan ? productionScenarios(selectedPlan) : []), [selectedPlan]);
  const [, validatedPlans] = useMemo(() => {
    const ideas = [];
    const validated = [];
    for (const plan of plans) {
      // A linked fiche created as a draft is still an idea until it is validated here or published.
      const list = productionPlanIsValidated(plan, staysByPlan.get(plan.id)) ? validated : ideas;
      list.push(plan);
    }
    return [ideas, validated];
  }, [plans, staysByPlan]);
  const seasonGroups = useMemo(() => seasonGroupsFor(validatedPlans).filter((group) => group.rows.length > 0), [validatedPlans]);
  const undatedPlans = validatedPlans.flatMap((plan) => {
    const count = plan.sessions.filter((session) => !isDatedStaySession(session)).length;
    return count ? [{ plan, count }] : [];
  });

  const writePlans = (nextPlans, nextSelectedId = selectedPlanId) => {
    setProduction({
      selectedPlanId: nextSelectedId,
      plans: nextPlans.map(normalizeProductionPlan),
    });
  };

  const updatePlan = (patch) => {
    if (!selectedPlan) return;
    writePlans(plans.map((plan, index) => (index === selectedIndex ? normalizeProductionPlan({ ...plan, ...patch }) : plan)));
  };

  const updatePlanById = (planId, patch) => {
    writePlans(plans.map((plan) => (plan.id === planId ? normalizeProductionPlan({ ...plan, ...patch }) : plan)));
  };

  const toggleAgeGroup = (age) => {
    if (!selectedPlan) return;
    const current = selectedPlan.ageGroups || [];
    updatePlan({ ageGroups: current.includes(age) ? current.filter((item) => item !== age) : [...current, age] });
  };

  const updateExpense = (expenseIndex, patch) => {
    if (!selectedPlan) return;
    updatePlan({
      expenses: selectedPlan.expenses.map((line, index) => (
        index === expenseIndex ? normalizeProductionExpense({ ...line, ...patch }) : line
      )),
    });
  };

  const duplicatePlan = () => {
    if (!selectedPlan) return;
    const id = `production-${Date.now()}`;
    writePlans([...plans, normalizeProductionPlan({ ...selectedPlan, id, name: `${selectedPlan.name || "Simulation"} - copie`, linkedStayId: "", planningStatus: "idea" })], id);
  };

  const addExpense = () => {
    if (!selectedPlan) return;
    updatePlan({
      expenses: [...selectedPlan.expenses, { label: "Nouvelle dépense", category: "Autre", unit: "fixed", quantity: 1, unitAmount: 0 }],
    });
  };

  const addDefaultExpenses = () => {
    if (!selectedPlan) return;
    const additions = DEFAULT_PRODUCTION_EXPENSES.filter((template) => (
      !selectedPlan.expenses.some((line) => (
        (template.key && line.key === template.key)
        || comparableExpenseLabel(line.label) === comparableExpenseLabel(template.label)
      ))
    ));

    if (!additions.length) {
      setStatus("Tous les postes du modèle EVCC sont déjà présents.");
      return;
    }

    updatePlan({ expenses: [...selectedPlan.expenses, ...deepClone(additions)] });
    setStatus(`${additions.length} poste${additions.length > 1 ? "s" : ""} du modèle EVCC ajouté${additions.length > 1 ? "s" : ""}.`);
  };

  const removeExpense = (expenseIndex) => {
    if (!selectedPlan) return;
    updatePlan({ expenses: selectedPlan.expenses.filter((_, index) => index !== expenseIndex) });
  };

  const addSession = () => {
    if (!selectedPlan) return;
    updatePlan({
      sessions: [...sessions, { startDate: "", endDate: "", childCount: amount(selectedPlan.childCount) }],
    });
  };

  const removeSession = (index) => {
    if (!selectedPlan || sessions.length <= 1) return;
    updatePlan({ sessions: sessions.filter((_, i) => i !== index) });
  };

  const updateSession = (index, patch) => {
    if (!selectedPlan) return;
    updatePlan({ sessions: sessions.map((session, i) => (i === index ? { ...session, ...patch } : session)) });
  };

  const setSessionChildCount = (index, value) => {
    if (!selectedPlan) return;
    const childCount = amount(value);
    updatePlan({
      childCount: index === 0 ? childCount : selectedPlan.childCount,
      sessions: sessions.map((session, sessionIndex) => (
        sessionIndex === index ? { ...session, childCount } : session
      )),
    });
  };

  const setMealPlan = (mode) => {
    updatePlan({ mealPlan: mode, animatorRatio: mode === "autogestion" ? 5 : 8 });
  };

  const persistProduction = async (placement) => {
    const dirty = plans.filter((plan) => plan.id === placement?.id
      || savedPlans.current.get(plan.id)?.fingerprint !== planFingerprint(plan));
    if (!dirty.length) return;
    const written = await runTransaction(db, async (transaction) => {
      const refs = dirty.map((plan) => doc(db, COLLECTIONS.PRODUCTION_PLANS, plan.id));
      const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
      return dirty.map((plan, index) => {
        const previous = snapshots[index].exists() ? planFromDocument(plan.id, snapshots[index].data()) : null;
        const name = plan.name || "sans nom";
        const changing = placement?.id === plan.id;
        if (previous?.removedFromProduction) {
          if (changing) throw new Error("Ce plan a été retiré de Production. Actualise la page.");
          return null;
        }
        const known = savedPlans.current.get(plan.id)?.revision || 0;
        if (previous && previous.revision !== known) {
          throw new Error(`Le plan « ${name} » vient d’être modifié par quelqu’un d’autre. Actualise la page avant d’enregistrer.`);
        }
        // La fiche liée et le statut appartiennent au serveur dès qu'ils y sont enregistrés.
        const next = {
          ...plan,
          linkedStayId: previous ? previous.linkedStayId || "" : plan.linkedStayId || "",
          planningStatus: changing ? placement.status : previous ? (previous.planningStatus || "") : (plan.planningStatus || "idea"),
          revision: known + 1,
        };
        transaction.set(refs[index], { ...next, updatedAt: serverTimestamp() });
        return next;
      }).filter(Boolean);
    });
    written.forEach(markSaved);
    const byId = new Map(written.map((plan) => [plan.id, plan]));
    setProduction((previous) => ({ ...previous, plans: previous.plans.map((plan) => byId.get(plan.id) || plan) }));
  };

  async function saveProduction(placement) {
    setSavingPlan(true);
    setStatus("Enregistrement…");
    try {
      await persistProduction(placement);
      setStatus(placement?.status === "validated" ? "Séjour validé."
        : placement ? "Séjour repassé en idée." : "Module production enregistré.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      setSavingPlan(false);
    }
  }

  function togglePlanningStatus() {
    if (!selectedPlan.name?.trim()) {
      setStatus("Renseigne le nom du séjour.");
      return;
    }
    return saveProduction({ id: selectedPlan.id, status: selectedIsValidated ? "idea" : "validated" });
  }

  async function syncPlan(plan, publish, options = {}) {
    const result = await changeStayLifecycle({ action: "syncProduction", plan, publish, ...options });
    markSaved(result.plan);
    writePlans(plans.map((item) => item.id === plan.id ? result.plan : item), plan.id);
    if (publish || !options.includeOperations) {
      setStatus(publish ? "Séjour mis en ligne." : "Fiche séjour synchronisée.");
      if (isAdmin || sections.includes("stays")) router.push("/dashboard/sejours/" + encodeURIComponent(result.stayId));
    }
  }

  async function saveStayDraft() {
    setCreatingStay(true);
    try {
      await syncPlan(selectedPlan, false);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setCreatingStay(false);
    }
  }

  function deletePlanById(planId) {
    const target = plans.find((plan) => plan.id === planId);
    if (target) setLifecycle({ action: "archivePlan", name: target.name, planId, linked: Boolean(target.linkedStayId || staysByPlan.get(target.id)) });
  }

  async function confirmLifecycle(options) {
    if (lifecycle.action === "publish") {
      await syncPlan(selectedPlan, true, options);
    } else if (lifecycle.action === "operations") {
      if (options.includeOperations && stayVisibility(lifecycle.stay) !== "online") {
        await syncPlan(selectedPlan, false, options);
      } else {
        await changeStayLifecycle({ action: "operations", stayId: lifecycle.stay.id, includeOperations: options.includeOperations });
      }
      setStatus(options.includeOperations ? "Séjour ajouté à Opérationnel et pédagogie." : "Séjour retiré de l’espace opérationnel.");
    } else {
      await changeStayLifecycle({ action: lifecycle.action, planId: lifecycle.planId, stayId: lifecycle.stayId, ...options });
      if (lifecycle.action === "archivePlan" || options.removeProduction) {
        writePlans(plans.filter((plan) => plan.id !== lifecycle.planId), selectedPlanId === lifecycle.planId ? "" : selectedPlanId);
      }
      setStatus(lifecycle.action === "archivePlan" ? "Plan retiré de Production." : "Séjour archivé.");
    }
    setLifecycle(null);
  }

  const createPlan = () => {
    const id = `production-${Date.now()}`;
    const newPlan = normalizeProductionPlan({
      id,
      name: "",
      stayCode: "",
      location: "",
      color: "",
      ageGroups: [],
      linkedStayId: "",
      planningStatus: "idea",
      pricePerChild: 0,
      childCount: 0,
      maxChildren: 0,
      extraRevenue: 0,
      sessions: [{ startDate: "", endDate: "", childCount: 0 }],
      mealPlan: "full",
      mealsPerDay: 3,
      mealCostPerPerson: 8,
      directorCount: 1,
      animatorCount: 4,
      animatorStaffingMode: "manual",
      animatorRatio: 8,
      directorNetDay: 90,
      animatorNetDay: 60,
      staffCostMultiplier: 1.35,
      notes: "",
      expenses: deepClone(DEFAULT_PRODUCTION_EXPENSES),
    });
    writePlans([...plans, newPlan], id);
    setReturnView(view === "plan" ? returnView : view);
    setEditingPlan(true);
    setView("plan");
  };

  const openPlan = (planId) => {
    setProduction((previous) => ({ ...previous, selectedPlanId: planId }));
    setReturnView(view === "plan" ? returnView : view);
    setEditingPlan(false);
    setView("plan");
  };

  if (loading || catalog.loading) {
    return (
      <div className="dash-page production-page">
        <section className="dash-section"><p className="dash-muted">Chargement du module de production...</p></section>
      </div>
    );
  }

  /* ─── Publication : bloc commun à la fiche d'un séjour validé et au plan en édition ─── */
  const renderPublishSection = () => (
    <section className="psheet-section">
      <div className="psheet-section-head">
        <div>
          <h3>Fiche séjour et publication</h3>
          <p>{linkedStay
            ? "Fiche liée · " + ({ online: "En ligne", offline: "Hors ligne", archived: "Archivée", draft: "Brouillon" })[linkedVisibility]
              + (inOperations ? " · En préparation opérationnelle" : "")
            : "Crée une fiche brouillon pour préparer les textes et les photos, puis choisis quand la mettre en ligne."}</p>
        </div>
        <div className="accounting-actions">
          {!catalog.loading && linkedVisibility !== "archived" && (
            <button type="button" className="dash-btn dash-btn-secondary" disabled={creatingStay} onClick={() => setLifecycle({
              action: "operations", name: selectedPlan.name, stay: linkedStay,
              dates: linkedVisibility === "online" ? linkedStay.dates : sessions,
            })}>{inOperations ? "Retirer de l’espace opérationnel" : "Activer la préparation"}</button>
          )}
          {linkedStay && linkedVisibility !== "archived" && (
            <button type="button" className="dash-btn dash-btn-danger" onClick={() => setLifecycle({
              action: "archive", name: selectedPlan.name, planId: selectedPlan.id, stayId: linkedStayId,
              linked: true, canRemoveProduction: true,
            })}>Archiver le séjour</button>
          )}
          <button type="button" className="dash-btn dash-btn-secondary" onClick={saveStayDraft} disabled={creatingStay}>
            {creatingStay ? "Enregistrement…" : linkedStayId ? "Synchroniser la fiche" : "Créer une fiche brouillon"}
          </button>
          <button type="button" className="dash-btn" disabled={creatingStay} onClick={() => setLifecycle({
            action: "publish", name: selectedPlan.name, stay: linkedStay, dates: sessions, linked: true, canRemoveProduction: true,
          })}>{linkedVisibility === "online" ? "Options de mise en ligne" : "Mettre en ligne"}</button>
        </div>
      </div>
      <p className="production-field-hint">
        La synchronisation reprend les dates et le prix du plan ({currency(publicPriceFor(selectedPlan))} affiché) sur la fiche liée.
        La préparation opérationnelle peut commencer avant l’ouverture des ventes.
      </p>
    </section>
  );

  /** Cellule de saisie numérique du tableur : vide plutôt que 0. */
  const numberCell = (value, onChange, { keepZero = false, ...props } = {}) => (
    <input type="number" inputMode="decimal" className="psheet-input psheet-number" value={value || (keepZero && value === 0) ? value : ""}
      onChange={(event) => onChange(event.target.value)} {...props} />
  );

  return (
    <div className="dash-page production-page">
      <header className="dash-page-header-row">
        <div className="dash-page-header">
          <h1>Production de séjour</h1>
          <p>Tous les séjours d’une période, de l’idée à la vente : étape, dates, chiffres prévus et inscrits.</p>
        </div>
        <div className="accounting-actions">
          {view !== "plan" && <button type="button" className="dash-btn dash-btn-primary" onClick={createPlan}>+ Nouveau séjour</button>}
          {view === "seasons" && <button type="button" className="dash-btn" disabled={savingPlan} onClick={() => saveProduction()}>Enregistrer</button>}
        </div>
      </header>
      {view === "ideas" ? (
        <nav className="mb-4 flex flex-wrap justify-end gap-x-5 gap-y-1 text-sm font-bold text-[#9c2a59]" aria-label="Autres vues">
          <button type="button" className="hover:underline" onClick={() => setView("seasons")}>Calendrier des séjours validés</button>
          <button type="button" className="hover:underline" onClick={() => setView("tracking")}>Suivi détaillé (ventes, transport)</button>
        </nav>
      ) : (
        <button type="button" className="mb-4 inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-[#9c2a59] hover:underline" disabled={savingPlan}
          onClick={() => setView(view === "plan" ? returnView : "ideas")}>
          ← {view === "plan" && returnView === "tracking" ? "Suivi détaillé" : view === "plan" && returnView === "seasons" ? "Calendrier" : "Tous les séjours"}
        </button>
      )}
      {status && <p className="accounting-status" role="status">{status}</p>}
      {lifecycle && <StayLifecycleDialog request={lifecycle} onClose={() => setLifecycle(null)} onConfirm={confirmLifecycle} />}


      {view === "ideas" ? (
        <ProductionSeasonTable plans={plans} staysByPlan={staysByPlan} catalog={catalog} period={period} onPeriodChange={setPeriod} onOpen={openPlan} />
      ) : view === "tracking" ? (
        <ProductionStayTracking plans={plans} staysByPlan={staysByPlan} catalog={catalog}
          canOpenOperations={isAdmin || SESSION_DASHBOARD_SECTIONS.some((section) => sections.includes(section))} onOpen={openPlan} />
      ) : view === "seasons" ? (
        <div className="production-seasons-recap">
          <section>
            <h2 className="text-xl font-bold text-[#24173D]">Séjours validés</h2>
            <p className="mt-1 text-sm text-[#6b5c7b]">Le calendrier affiche les sessions dont les dates sont fixées.</p>
          </section>
          {!validatedPlans.length && <EmptyState title="Aucun séjour validé">Valide un séjour depuis son plan pour le retrouver ici.</EmptyState>}
          {seasonGroups.map((group) => (
            <Fragment key={group.season}>
              <div className="production-season-card">
                <div className="production-season-head">
                  <h3>{group.season}</h3>
                  {group.rows.length > 0 && <span>{group.rangeLabel}</span>}
                </div>
                {!group.rows.length ? (
                  <p className="dash-muted">Aucune semaine simulée sur cette saison.</p>
                ) : (
                  <div className="production-timeline-wrap">
                    <div className="production-timeline-grid" style={{ width: `${LABEL_WIDTH + group.days.length * DAY_WIDTH}px` }}>
                      <div className="production-timeline-row production-timeline-months-row">
                        <div className="production-timeline-label-cell" style={{ width: LABEL_WIDTH }} />
                        {group.months.map((month) => (
                          <div key={month.key} className="production-timeline-month-cell" style={{ width: month.count * DAY_WIDTH }}>{month.label}</div>
                        ))}
                      </div>
                      <div className="production-timeline-row">
                        <div className="production-timeline-label-cell" style={{ width: LABEL_WIDTH }} />
                        {group.days.map((day) => (
                          <div key={day.date} className={`production-timeline-daycell ${day.isWeekend ? "is-weekend" : ""}`} style={{ width: DAY_WIDTH }}>{day.letter}</div>
                        ))}
                      </div>
                      <div className="production-timeline-row">
                        <div className="production-timeline-label-cell" style={{ width: LABEL_WIDTH }} />
                        {group.days.map((day) => (
                          <div key={day.date} className={`production-timeline-daycell ${day.isWeekend ? "is-weekend" : ""}`} style={{ width: DAY_WIDTH }}>{day.dayNumber}</div>
                        ))}
                      </div>
                      {group.holidayZones.map((holiday) => {
                        const startIndex = Math.max(dayIndexOf(group.days, holiday.startDate), 0);
                        const span = Math.max(daysBetween(holiday.startDate, holiday.endDate), 1);
                        const holidayTitle = `Zone ${holiday.zone} · ${formatFr(holiday.startDate)} → ${formatFr(holiday.endDate)} · Reprise le ${formatFr(holiday.returnDate)} · Académies : ${holiday.academies} · Villes repères : ${holiday.cities}`;
                        return (
                          <div className="production-timeline-row production-timeline-holiday-row" key={holiday.zone}>
                            <div className="production-timeline-label-cell" style={{ width: LABEL_WIDTH }}>Vacances · zone {holiday.zone}</div>
                            <div className="production-timeline-row-track" style={{ width: group.days.length * DAY_WIDTH }}>
                              {group.days.map((day, index) => day.isWeekend && (
                                <div key={day.date} className="production-timeline-weekend-col" style={{ left: `${index * DAY_WIDTH}px`, width: `${DAY_WIDTH}px` }} />
                              ))}
                              <div
                                className="production-timeline-holiday-bar"
                                style={{
                                  left: `${startIndex * DAY_WIDTH}px`,
                                  width: `${span * DAY_WIDTH}px`,
                                  background: holiday.background,
                                  borderColor: holiday.color,
                                  color: holiday.color,
                                }}
                                title={holidayTitle}
                                aria-label={holidayTitle}
                                tabIndex={0}
                              >
                                Zone {holiday.zone} · {formatFr(holiday.startDate)} → {formatFr(holiday.endDate)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {group.rows.map((row) => (
                        <div className="production-timeline-row production-timeline-plan-row" key={row.planId}>
                          <div className="production-timeline-label-cell" style={{ width: LABEL_WIDTH }} title={row.planName}>{row.planName}</div>
                          <div className="production-timeline-row-track" style={{ width: group.days.length * DAY_WIDTH }}>
                            {group.days.map((day, index) => day.isWeekend && (
                              <div key={day.date} className="production-timeline-weekend-col" style={{ left: `${index * DAY_WIDTH}px`, width: `${DAY_WIDTH}px` }} />
                            ))}
                            {row.sessions.map((session) => {
                              const startIndex = Math.max(dayIndexOf(group.days, session.startDate), 0);
                              const span = Math.max(daysBetween(session.startDate, session.endDate), 1);
                              const durationLabel = `${formatFr(session.startDate)} → ${formatFr(session.endDate)} (${span}j)`;
                              return (
                                <div
                                  key={session.key}
                                  className="production-timeline-bar"
                                  style={{ left: `${startIndex * DAY_WIDTH}px`, width: `${span * DAY_WIDTH}px`, background: row.color }}
                                  title={`${row.planName} · ${durationLabel}`}
                                >
                                  <span>{durationLabel}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    {group.holidayZones.length > 0 && (
                      <div className="production-holiday-details">
                        {group.holidayZones.map((holiday) => (
                          <div className="production-holiday-detail" key={holiday.zone}>
                            <div className="production-holiday-detail-head">
                              <span className="production-holiday-swatch" style={{ background: holiday.color }} />
                              <strong>Zone {holiday.zone}</strong>
                              <span>{formatFr(holiday.startDate)} → {formatFr(holiday.endDate)} · reprise {formatFr(holiday.returnDate)}</span>
                            </div>
                            <p><strong>Académies :</strong> {holiday.academies}</p>
                            <p><strong>Villes repères :</strong> {holiday.cities}</p>
                          </div>
                        ))}
                        <a
                          className="production-holiday-source"
                          href="https://www.legifrance.gouv.fr/loda/id/JORFTEXT000052416058"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Calendrier scolaire officiel 2026-2027
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {group.rows.length > 0 && (
                <ProductionStayTable
                  title={"Séjours " + group.season.toLocaleLowerCase("fr")}
                  rows={group.rows}
                  onUpdate={updatePlanById}
                  onOpen={openPlan}
                  onDelete={deletePlanById}
                />
              )}
            </Fragment>
          ))}
          {undatedPlans.length > 0 && (
            <section className="production-season-card">
              <div className="production-season-head"><h3>Validés à dater</h3></div>
              <ul className="divide-y divide-[#eee6f3]">
                {undatedPlans.map(({ plan, count }) => (
                  <li key={plan.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <button type="button" className="production-link-button" onClick={() => openPlan(plan.id)}>{plan.name || "Séjour sans nom"}</button>
                    <span className="text-sm text-[#6b5c7b]">{count} session{count > 1 ? "s" : ""} à dater</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : !selectedPlan ? (
        <div className="production-main">
          <div className="production-empty-state">
            <p>Aucune simulation de production pour l'instant.</p>
            <button type="button" className="dash-btn" onClick={createPlan}>+ Nouveau séjour</button>
          </div>
        </div>
      ) : (
        selectedIsValidated && !editingPlan ? (
          <ProductionStaySummary
            plan={selectedPlan}
            stay={linkedStay}
            catalogSessions={linkedStay ? catalog.sessions.filter((session) => session.sejourId === linkedStay.id) : []}
            breakEvenChildren={breakEvenChildren}
            onEdit={() => setEditingPlan(true)}
            publishSection={renderPublishSection()}
          />
        ) : (
        <fieldset disabled={savingPlan} className="production-main psheet min-w-0">
          <div className="psheet-bar">
            <div className="psheet-bar-head">
              <Badge tone={selectedIsValidated ? "info" : "neutral"}>{selectedIsValidated ? "Validé" : "Idée"}</Badge>
              <strong className="psheet-bar-name">{selectedPlan.name || "Nouveau séjour"}</strong>
              {planDirty ? <span className="psheet-dirty">Non enregistré</span> : <span className="psheet-saved">Enregistré</span>}
            </div>
            <dl className="psheet-kpis">
              <div><dt>Recettes</dt><dd>{currency(planTotals.revenue)}</dd></div>
              <div><dt>Dépenses</dt><dd>{currency(planTotals.expenses)}</dd></div>
              <div><dt>dont siège</dt><dd>{currency(planTotals.office)}</dd></div>
              <div><dt>dont enveloppe direction</dt><dd>{currency(planTotals.direction)}</dd></div>
              <div>
                <dt>Marge</dt>
                <dd className={planTotals.margin < 0 ? "is-negative" : "is-positive"}>
                  {currency(planTotals.margin)} <small>{planTotals.revenue > 0 ? ((planTotals.margin / planTotals.revenue) * 100).toFixed(1) + " %" : ""}</small>
                </dd>
              </div>
              <div><dt>Rentable dès</dt><dd>{breakEvenChildren != null ? breakEvenChildren + " enfants" : "—"}</dd></div>
            </dl>
            <div className="psheet-bar-actions">
              <button type="button" className="dash-btn dash-btn-primary" disabled={!planDirty || savingPlan} onClick={() => saveProduction()}>Enregistrer</button>
              {selectedIsValidated ? (
                <button type="button" className="dash-btn" onClick={async () => { if (planDirty) await saveProduction(); setEditingPlan(false); }}>
                  {planDirty ? "Enregistrer et voir la fiche" : "Voir la fiche"}
                </button>
              ) : (
                <button type="button" className="dash-btn" onClick={togglePlanningStatus}>Valider le séjour</button>
              )}
            </div>
          </div>

          <section className="psheet-section">
            <h3>Séjour</h3>
            <div className="psheet-kv">
              <label><span>Nom</span><input className="psheet-input" value={selectedPlan.name || ""} placeholder="ex : Colo Surf Camp" onChange={(event) => updatePlan({ name: event.target.value })} /></label>
              <label><span>Lieu</span><input className="psheet-input" value={selectedPlan.location || ""} placeholder="ex : Dax, Landes" onChange={(event) => updatePlan({ location: event.target.value })} /></label>
              <label>
                <span>Type</span>
                <select className="psheet-input" value={productionStayType(selectedPlan)} onChange={(event) => updatePlan({ stayType: event.target.value })}>
                  <option value="">À préciser</option>
                  {PRODUCTION_STAY_TYPES.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
                </select>
              </label>
              <label><span>Code</span><input className="psheet-input" value={selectedPlan.stayCode || ""} placeholder="ex : ABC" onChange={(event) => updatePlan({ stayCode: event.target.value })} /></label>
              <label><span>Places max / session</span>{numberCell(selectedPlan.maxChildren, (value) => updatePlan({ maxChildren: amount(value) }), { min: 0, step: 1, placeholder: "35" })}</label>
              <label>
                <span>Repas</span>
                <select className="psheet-input" value={selectedPlan.mealPlan || "full"} onChange={(event) => setMealPlan(event.target.value)}>
                  <option value="full">Pension complète</option>
                  <option value="autogestion">Auto-gestion</option>
                </select>
              </label>
              <label>
                <span>Couleur calendrier</span>
                <input type="color" className="psheet-color" value={selectedPlan.color || categoryColor(selectedPlan.name || selectedPlan.id)} onChange={(event) => updatePlan({ color: event.target.value })} />
              </label>
              <div className="psheet-kv-cell">
                <span>Âges</span>
                <div className="psheet-ages">
                  {AGE_GROUP_OPTIONS.map((age) => (
                    <button type="button" key={age} aria-pressed={(selectedPlan.ageGroups || []).includes(age)} onClick={() => toggleAgeGroup(age)}>{age}</button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="psheet-section">
            <div className="psheet-section-head">
              <h3>Sessions <small>{selectedPlan.days || 0} jours · la fin de S1 fixe la durée des autres</small></h3>
              <button type="button" className="dash-btn dash-btn-secondary" onClick={addSession}>+ Session</button>
            </div>
            <div className="psheet-scroll">
              <table className="psheet-table">
                <thead>
                  <tr>
                    <th scope="col">Session</th><th scope="col">Début</th><th scope="col">Fin</th><th scope="col" className="is-num">Enfants</th>
                    <th scope="col" className="is-num">Recettes</th><th scope="col" className="is-num">Dépenses</th><th scope="col" className="is-num">Enveloppe direction</th><th scope="col" className="is-num">Marge</th><th scope="col"><span className="sr-only">Retirer</span></th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session, index) => {
                    const result = sessionResults[index];
                    return (
                      <tr key={index}>
                        <th scope="row">S{index + 1}</th>
                        <td><input type="date" className="psheet-input" aria-label={`Début S${index + 1}`} value={session.startDate || ""} onChange={(event) => updateSession(index, { startDate: event.target.value })} /></td>
                        <td>
                          {index === 0
                            ? <input type="date" className="psheet-input" aria-label="Fin S1" min={session.startDate || undefined} value={session.endDate || ""} onChange={(event) => updateSession(index, { endDate: event.target.value })} />
                            : <span className="psheet-computed">{session.endDate ? formatFr(session.endDate) : "—"}</span>}
                        </td>
                        <td>{numberCell(sessionChildCount(selectedPlan, session), (value) => setSessionChildCount(index, value), { min: 0, step: 1, "aria-label": `Enfants S${index + 1}` })}</td>
                        <td className="is-num psheet-computed">{currency(result.revenue)}</td>
                        <td className="is-num psheet-computed">{currency(result.totalExpenses)}</td>
                        <td className="is-num psheet-computed">{currency(result.directionExpenses)}</td>
                        <td className={"is-num psheet-computed " + (result.margin < 0 ? "is-negative" : "is-positive")}>{currency(result.margin)}</td>
                        <td><button type="button" className="psheet-remove" onClick={() => removeSession(index)} disabled={sessions.length <= 1} aria-label={`Retirer S${index + 1}`}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan="3">Total</th>
                    <td className="is-num">{planTotals.children}</td>
                    <td className="is-num">{currency(planTotals.revenue)}</td>
                    <td className="is-num">{currency(planTotals.expenses)}</td>
                    <td className="is-num">{currency(planTotals.direction)}</td>
                    <td className={"is-num " + (planTotals.margin < 0 ? "is-negative" : "is-positive")}>{currency(planTotals.margin)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section className="psheet-section">
            <h3>Prix</h3>
            <div className="psheet-kv">
              <label><span>Prix / enfant hors transport</span>{numberCell(selectedPlan.pricePerChild, (value) => updatePlan({ pricePerChild: amount(value) }), { min: 0, step: 0.01, placeholder: "250" })}</label>
              <label><span>Prix affiché sur le site</span>{numberCell(selectedPlan.catalogPricePerChild, (value) => updatePlan({ catalogPricePerChild: amount(value) }), { min: 0, step: 0.01, placeholder: String(selectedPlan.pricePerChild || "") })}</label>
              <label><span>Autres recettes (subventions…)</span>{numberCell(selectedPlan.extraRevenue, (value) => updatePlan({ extraRevenue: amount(value) }), { min: 0, step: 0.01, placeholder: "0" })}</label>
              <div className="psheet-kv-cell"><span>Prix d’équilibre (S1)</span><strong className="psheet-computed">{currency(computed.breakEvenPrice)}</strong></div>
            </div>
            <div className="psheet-tiers">
              <span>Prix pour une marge de</span>
              {PRICE_TIERS.map((tier) => {
                const price = priceForMargin(computed, tier.rate);
                return (
                  <button type="button" key={tier.key} aria-pressed={Math.abs(price - amount(selectedPlan.pricePerChild)) < 0.01} onClick={() => updatePlan({ pricePerChild: price })}>
                    {(tier.rate * 100).toFixed(0)} % · {currency(price)}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="psheet-section">
            <h3>Équipe <small>base S1 · {amount(selectedPlan.childCount)} enfants · {selectedPlan.days || 0} jours</small></h3>
            <div className="psheet-scroll">
              <table className="psheet-table">
                <thead>
                  <tr><th scope="col">Poste</th><th scope="col" className="is-num">Nombre</th><th scope="col" className="is-num">Net / jour</th><th scope="col" className="is-num">Coût chargé</th></tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Direction</th>
                    <td>{numberCell(selectedPlan.directorCount, (value) => updatePlan({ directorCount: amount(value) }), { min: 0, step: 1, keepZero: true, "aria-label": "Nombre de directeurs" })}</td>
                    <td>{numberCell(selectedPlan.directorNetDay, (value) => updatePlan({ directorNetDay: amount(value) }), { min: 0, step: 0.01, "aria-label": "Salaire net par jour de la direction" })}</td>
                    <td className="is-num psheet-computed">{currency(simulatedDirectorNet * amount(selectedPlan.staffCostMultiplier || 1))}</td>
                  </tr>
                  <tr>
                    <th scope="row">
                      <select className="psheet-input psheet-inline-select" aria-label="Calcul du nombre d’animateurs" value={["ratio", "thresholds"].includes(selectedPlan.animatorStaffingMode) ? selectedPlan.animatorStaffingMode : "manual"}
                        onChange={(event) => updatePlan({
                          animatorStaffingMode: event.target.value,
                          // Premiers paliers proposés d'après la proportion actuelle du plan, à ajuster.
                          ...(event.target.value === "thresholds" && !normalizeAnimatorThresholds(selectedPlan.animatorThresholds).length
                            ? { animatorThresholds: suggestedAnimatorThresholds(selectedPlan) } : {}),
                        })}>
                        <option value="manual">Animation (nombre)</option>
                        <option value="ratio">Animation (1 pour N enfants)</option>
                        <option value="thresholds">Animation (par paliers)</option>
                      </select>
                    </th>
                    <td>
                      {selectedPlan.animatorStaffingMode === "thresholds" ? (
                        <div className="psheet-ratio"><small>{computed.animatorCount} pour {amount(selectedPlan.childCount)} enfants</small></div>
                      ) : selectedPlan.animatorStaffingMode === "ratio" ? (
                        <div className="psheet-ratio">
                          {numberCell(selectedPlan.animatorRatio ?? 8, (value) => updatePlan({ animatorRatio: amount(value) }), { min: 1, step: 1, "aria-label": "Enfants par animateur" })}
                          <small>= {computed.animatorCount}</small>
                        </div>
                      ) : numberCell(selectedPlan.animatorCount, (value) => updatePlan({ animatorCount: amount(value) }), { min: 0, step: 1, keepZero: true, "aria-label": "Nombre d’animateurs" })}
                    </td>
                    <td>{numberCell(selectedPlan.animatorNetDay, (value) => updatePlan({ animatorNetDay: amount(value) }), { min: 0, step: 0.01, "aria-label": "Salaire net par jour de l’animation" })}</td>
                    <td className="is-num psheet-computed">{currency(simulatedAnimatorNet * amount(selectedPlan.staffCostMultiplier || 1))}</td>
                  </tr>
                  {selectedPlan.animatorStaffingMode === "thresholds" && (
                    <tr>
                      <td colSpan={4}>
                        <AnimatorThresholds thresholds={selectedPlan.animatorThresholds || []} onChange={(animatorThresholds) => updatePlan({ animatorThresholds })} />
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">Coefficient charges</th>
                    <td>{numberCell(selectedPlan.staffCostMultiplier ?? 1.35, (value) => updatePlan({ staffCostMultiplier: amount(value) }), { min: 1, step: 0.01, "aria-label": "Coefficient de charges" })}</td>
                    <td className="psheet-hint">1,35 = net + 35 %</td>
                    <td className="is-num"><strong>{currency(computed.simulatedStaffCost)}</strong></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="psheet-section">
            <div className="psheet-section-head">
              <h3>Dépenses <small>base S1 · {amount(selectedPlan.childCount)} enfants</small></h3>
              <div className="accounting-actions">
                <button type="button" className="dash-btn dash-btn-secondary" onClick={addDefaultExpenses}>+ Modèle EVCC</button>
                <button type="button" className="dash-btn dash-btn-secondary" onClick={addExpense}>+ Ligne</button>
              </div>
            </div>
            <div className="psheet-scroll">
              <table className="psheet-table psheet-expenses">
                <thead>
                  <tr>
                    <th scope="col">Intitulé</th><th scope="col">Catégorie</th><th scope="col">Réglé par</th><th scope="col">Unité</th><th scope="col" className="is-num">Qté</th>
                    <th scope="col" className="is-num">Prix unit.</th><th scope="col">Calcul</th><th scope="col" className="is-num">Total</th><th scope="col"><span className="sr-only">Retirer</span></th>
                  </tr>
                </thead>
                <tbody>
                  {computed.expenseRows.map((line, index) => (
                    <tr key={index}>
                      <td><input className="psheet-input" aria-label="Intitulé" value={line.label || ""} placeholder="Hébergement, activité…" onChange={(event) => updateExpense(index, { label: event.target.value })} /></td>
                      <td>
                        <div className="psheet-category">
                          <span style={{ background: categoryColor(line.category) }} aria-hidden="true" />
                          <input className="psheet-input" aria-label="Catégorie" value={line.category || ""} placeholder="Catégorie" onChange={(event) => updateExpense(index, { category: event.target.value })} />
                        </div>
                      </td>
                      <td>
                        <select className={"psheet-input psheet-payer" + (line.paidBy === "direction" ? " is-direction" : "")} aria-label="Réglé par" value={line.paidBy} onChange={(event) => updateExpense(index, { paidBy: event.target.value })}>
                          {PRODUCTION_PAYERS.map((payer) => <option key={payer.key} value={payer.key}>{payer.label}</option>)}
                        </select>
                      </td>
                      <td>
                        <select className="psheet-input" aria-label="Unité" value={line.unit || "fixed"} onChange={(event) => updateExpense(index, { unit: event.target.value })}>
                          {PRODUCTION_UNITS.map((unit) => <option key={unit.key} value={unit.key}>{unit.label}</option>)}
                        </select>
                      </td>
                      <td>{numberCell(line.quantity ?? 1, (value) => updateExpense(index, { quantity: amount(value) }), { step: 0.01, keepZero: true, "aria-label": "Quantité" })}</td>
                      <td>{numberCell(line.unitAmount ?? 0, (value) => updateExpense(index, { unitAmount: amount(value) }), { step: 0.01, keepZero: true, "aria-label": "Prix unitaire" })}</td>
                      <td className="psheet-hint">{line.formula}</td>
                      <td className="is-num"><strong>{currency(line.total)}</strong></td>
                      <td><button type="button" className="psheet-remove" onClick={() => removeExpense(index)} aria-label={`Retirer ${line.label || "la ligne"}`}>×</button></td>
                    </tr>
                  ))}
                  <tr className="is-calculated">
                    <td><strong>Salaires et charges</strong></td>
                    <td>RH</td>
                    <td className="psheet-payer">Siège</td>
                    <td colSpan="3" className="psheet-hint">calculé depuis l’équipe</td>
                    <td className="psheet-hint">{computed.calculatedExpenseRows[0].formula}</td>
                    <td className="is-num"><strong>{currency(computed.rhCost)}</strong></td>
                    <td />
                  </tr>
                  <tr className="is-calculated">
                    <td><strong>Nourriture</strong></td>
                    <td>Nourriture</td>
                    <td>
                      {selectedPlan.mealPlan === "autogestion"
                        ? <select className={"psheet-input psheet-payer" + (selectedPlan.foodPaidBy === "direction" ? " is-direction" : "")} aria-label="Nourriture réglée par" value={selectedPlan.foodPaidBy} onChange={(event) => updatePlan({ foodPaidBy: event.target.value })}>
                          {PRODUCTION_PAYERS.map((payer) => <option key={payer.key} value={payer.key}>{payer.label}</option>)}
                        </select>
                        : <span className="psheet-hint">—</span>}
                    </td>
                    {selectedPlan.mealPlan === "autogestion" ? (
                      <>
                        <td className="psheet-hint">repas / jour · € / repas</td>
                        <td>{numberCell(selectedPlan.mealsPerDay ?? 3, (value) => updatePlan({ mealsPerDay: amount(value) }), { min: 0, step: 1, "aria-label": "Repas par jour" })}</td>
                        <td>{numberCell(selectedPlan.mealCostPerPerson, (value) => updatePlan({ mealCostPerPerson: amount(value) }), { min: 0, step: 0.01, "aria-label": "Coût par repas et par personne" })}</td>
                      </>
                    ) : <td colSpan="3" className="psheet-hint">pension complète, incluse dans l’hébergement</td>}
                    <td className="psheet-hint">{selectedPlan.mealPlan === "autogestion" ? computed.calculatedExpenseRows[1].formula : ""}</td>
                    <td className="is-num"><strong>{currency(computed.foodCost)}</strong></td>
                    <td />
                  </tr>
                </tbody>
                <tfoot>
                  <tr><th scope="row" colSpan="7">Total des dépenses (S1)</th><td className="is-num">{currency(computed.totalExpenses)}</td><td /></tr>
                  <tr className="is-split"><th scope="row" colSpan="7">dont réglé par le siège</th><td className="is-num">{currency(computed.officeExpenses)}</td><td /></tr>
                  <tr className="is-split"><th scope="row" colSpan="7">dont enveloppe de la direction (dépensée sur place)</th><td className="is-num">{currency(computed.directionExpenses)}</td><td /></tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section className="psheet-section">
            <h3>Remplissage</h3>
            <div className="psheet-scroll">
              <table className="psheet-table">
                <thead>
                  <tr><th scope="col">Scénario (S1)</th><th scope="col" className="is-num">Enfants</th><th scope="col" className="is-num">Équipe</th><th scope="col" className="is-num">Recettes</th><th scope="col" className="is-num">Dépenses</th><th scope="col" className="is-num">Marge</th></tr>
                </thead>
                <tbody>
                  {scenarios.map(({ key, label, rate, computed: scenario }) => (
                    <tr key={key}>
                      <th scope="row">{label} <small className="psheet-hint">{Math.round(rate * 100)} % des places</small></th>
                      <td className="is-num">{scenario.childCount}</td>
                      <td className="is-num">{amount(selectedPlan.directorCount)} + {scenario.animatorCount}</td>
                      <td className="is-num">{currency(scenario.revenue)}</td>
                      <td className="is-num">{currency(scenario.totalExpenses)}</td>
                      <td className={"is-num " + (scenario.margin < 0 ? "is-negative" : "is-positive")}>{currency(scenario.margin)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="psheet-hint">
              Rentable à partir de <strong>{breakEvenChildren != null ? breakEvenChildren + " enfants" : "plus de 200 enfants"}</strong> par session
              {amount(selectedPlan.maxChildren) > 0 ? " sur " + amount(selectedPlan.maxChildren) + " places." : " · places max à renseigner."}
            </p>
          </section>

          <section className="psheet-section">
            <h3>Notes</h3>
            <textarea className="psheet-input psheet-notes" aria-label="Notes de production" value={selectedPlan.notes || ""} placeholder="Contacts, options, points à vérifier…" onChange={(event) => updatePlan({ notes: event.target.value })} />
          </section>

          {renderPublishSection()}

          <div className="psheet-footer">
            <button type="button" className="dash-btn dash-btn-secondary" onClick={duplicatePlan}>Dupliquer</button>
            {selectedIsValidated && <button type="button" className="dash-btn dash-btn-secondary" onClick={togglePlanningStatus}>Repasser en idée</button>}
            <button type="button" className="dash-btn dash-btn-danger" onClick={() => deletePlanById(selectedPlan.id)}>Supprimer</button>
          </div>
        </fieldset>
        )
      )}
    </div>
  );
}
