"use client";

import { Fragment, useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { doc, getDoc, runTransaction, serverTimestamp } from "firebase/firestore";
import { useRouter } from "next/navigation";
import { db } from "@/src/lib/firebase";
import { useAuth } from "@/src/contexts/AuthContext";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { WINTER_SCHOOL_HOLIDAYS_2027 } from "@/src/lib/schoolHolidays";
import { SESSION_DASHBOARD_SECTIONS } from "@/src/lib/dashboardSessions";
import { isDatedStaySession, stayInOperations, stayVisibility } from "@/src/lib/stayLifecycle";
import { useSessionCatalog } from "@/src/lib/sessions";
import { productionPlanIsValidated, productionStaysByPlan, productionStayType, PRODUCTION_STAY_TYPES } from "@/src/lib/productionPlanning";
import { Badge, EmptyState } from "@/src/components/espace/ui";
import ProductionIdeas from "./ProductionIdeas";
import ProductionStayTracking from "./ProductionStayTracking";
import StayLifecycleDialog, { changeStayLifecycle } from "./StayLifecycleDialog";
import {
  PRODUCTION_REPORT_ID, PRODUCTION_UNITS, DEFAULT_PRODUCTION_EXPENSES,
  amount, currency, deepClone, daysBetween, addDays,
  normalizeProductionExpense, normalizeProductionPlan, computeProduction, computeProductionSession,
  computeProductionTransport, sessionChildCount,
} from "@/src/lib/productionBudget";

/* ─── KPI icon SVGs ──────────────────────────────────────────────────── */
function IconCoins() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor">
      <path d="M17 7a5 5 0 0 0-4-2c-2.8 0-5 2.5-5 7s2.2 7 5 7a5 5 0 0 0 4-2M4 10h7M4 14h6" />
    </svg>
  );
}
function IconTrend({ up = true }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor">
      {up ? <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> : <path d="M3 7l6 6 4-4 8 8M15 17h6v-6" />}
    </svg>
  );
}
function IconTarget() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor">
      <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" />
    </svg>
  );
}

const DAY_WIDTH = 28;
const LABEL_WIDTH = 170;


const DEFAULT_PRODUCTION = {
  selectedPlanId: "",
  plans: [],
};

const PRODUCTION_TABS = [
  { key: "assumptions", label: "Séjour & RH" },
  { key: "food", label: "Nourriture" },
  { key: "expenses", label: "Tableau dépenses" },
  { key: "summary", label: "Synthèse" },
  { key: "profitability", label: "Rentabilité" },
  { key: "transport", label: "Transport" },
  { key: "publish", label: "Fiche et publication" },
];

const PRICE_TIERS = [
  { key: "low", label: "Prix bas", rate: 0.05 },
  { key: "mid", label: "Prix moyen", rate: 0.12 },
  { key: "high", label: "Prix haut", rate: 0.2 },
];

const SEASONS = ["Hiver", "Été"];
const AGE_GROUP_OPTIONS = ["6-8 ans", "9-11 ans", "12-14 ans", "15-17 ans"];
const WEEKDAY_LETTERS_MON_FIRST = ["L", "M", "M", "J", "V", "S", "D"];

const WIZARD_STEP_DEFS = [
  { key: "identity", label: "Séjour" },
  { key: "weeks", label: "Semaines & RH" },
  { key: "expenses", label: "Budget" },
  { key: "pricing", label: "Prix & rentabilité" },
];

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

function isAccommodationExpense(line) {
  const searchable = comparableExpenseLabel(`${line?.label || ""} ${line?.category || ""}`);
  return line?.key === "accommodation" || searchable.includes("hebergement");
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
                <th>Marge transport</th>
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
                  transport: computeProductionTransport(plan, sessionChildCount(plan, session)),
                }));
                const totals = sessionComputations.reduce((sum, { computed, transport }) => ({
                  revenue: sum.revenue + computed.revenue,
                  expenses: sum.expenses + computed.totalExpenses,
                  children: sum.children + computed.childCount,
                  transportMargin: sum.transportMargin + transport.margin,
                }), { revenue: 0, expenses: 0, children: 0, transportMargin: 0 });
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
                          title="Couleur de ce séjour dans le récap saisons"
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
                      <td className={totals.transportMargin >= 0 ? "production-margin-positive" : "production-margin-negative"}>{currency(totals.transportMargin)}</td>
                      <td>{plan.linkedStayId ? "Fiche liée" : "Production"}</td>
                      <td><button type="button" className="dash-btn dash-btn-secondary" onClick={() => onOpen(plan.id)}>Ouvrir</button></td>
                      <td><button type="button" className="accounting-table-remove" onClick={() => onDelete(plan.id)}>Supprimer</button></td>
                    </tr>
                    {sessionComputations.map(({ session, computed: sessionComputed, transport: sessionTransport, index: sessionIndex }) => (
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
                        <td className={sessionTransport.margin >= 0 ? "production-margin-positive" : "production-margin-negative"}>{currency(sessionTransport.margin)}</td>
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
  const [fromTracking, setFromTracking] = useState(false);
  const [activeTab, setActiveTab] = useState("assumptions");
  const [sensitivityRange, setSensitivityRange] = useState({ start: null, end: null, step: 1 });
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardError, setWizardError] = useState("");
  const [savingWizard, setSavingWizard] = useState(false);
  const [createModalContext, setCreateModalContext] = useState(null);
  const [portalMounted, setPortalMounted] = useState(false);

  useEffect(() => {
    setPortalMounted(true);
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const accountingSnapshot = await getDoc(doc(db, COLLECTIONS.ACCOUNTING_REPORTS, PRODUCTION_REPORT_ID));
        const saved = accountingSnapshot.exists() ? accountingSnapshot.data()?.production : null;
        setProduction({
          selectedPlanId: saved?.selectedPlanId || "",
          plans: Array.isArray(saved?.plans) ? saved.plans : [],
        });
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
  const transportComputed = selectedPlan ? computeProductionTransport(selectedPlan, computed.childCount) : null;
  // Prix moyen des gares de la fiche liée (supplément aller-retour), pour pré-remplir le prix transport.
  const stationPrices = (Array.isArray(linkedStay?.stations) ? linkedStay.stations : [])
    .map((station) => amount(station?.priceExtra)).filter((price) => price > 0);
  const averageStationPrice = stationPrices.length ? Math.round(stationPrices.reduce((sum, price) => sum + price, 0) / stationPrices.length) : 0;
  const accommodationExpense = selectedPlan?.expenses?.find(isAccommodationExpense);
  const accommodationCost = amount(accommodationExpense?.unitAmount);

  useEffect(() => {
    if (activeTab === "food" && selectedPlan && selectedPlan.mealPlan !== "autogestion") {
      setActiveTab("assumptions");
    }
  }, [activeTab, selectedPlan?.mealPlan]);

  const visibleTabs = PRODUCTION_TABS.filter((tab) => tab.key !== "food" || (selectedPlan && selectedPlan.mealPlan === "autogestion"));
  const wizardSteps = WIZARD_STEP_DEFS;
  const safeWizardStep = Math.min(wizardStep, wizardSteps.length - 1);
  const currentWizardStep = wizardSteps[safeWizardStep];

  const simulatedDirectorNet = selectedPlan ? amount(selectedPlan.directorCount) * amount(selectedPlan.directorNetDay) * amount(selectedPlan.days) : 0;
  const simulatedAnimatorNet = selectedPlan ? computed.animatorCount * amount(selectedPlan.animatorNetDay) * amount(selectedPlan.days) : 0;
  const simulatedNet = simulatedDirectorNet + simulatedAnimatorNet;
  const simulatedCharges = selectedPlan ? Math.max(computed.simulatedStaffCost - simulatedNet, 0) : 0;
  const targetMarginRate = selectedPlan && amount(computed.revenue) > 0 ? computed.marginRate : 0;
  const recommendedPrice = selectedPlan ? priceForMargin(computed, 0.12) : 0;
  const breakEvenChildren = useMemo(() => (selectedPlan ? findBreakEvenChildren(selectedPlan) : null), [selectedPlan]);
  const sensitivityDefaultStart = selectedPlan ? Math.max(1, Math.min(amount(selectedPlan.childCount), breakEvenChildren || amount(selectedPlan.childCount)) - 5) : 1;
  const sensitivityDefaultEnd = selectedPlan ? Math.max(amount(selectedPlan.childCount), breakEvenChildren || 0) + 10 : 1;
  const sensitivityStart = sensitivityRange.start ?? sensitivityDefaultStart;
  const sensitivityEnd = sensitivityRange.end ?? sensitivityDefaultEnd;
  const sensitivityStep = Math.max(amount(sensitivityRange.step ?? 1), 1);
  const sensitivityRows = [];
  if (selectedPlan) {
    for (let count = sensitivityStart; count <= sensitivityEnd && sensitivityRows.length < 200; count += sensitivityStep) {
      sensitivityRows.push(computeProduction(selectedPlan, { childCount: count }));
    }
  }
  const [ideas, validatedPlans] = useMemo(() => {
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

  const updateTransport = (patch) => updatePlan({ transport: { ...selectedPlan.transport, ...patch } });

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

  const setAccommodationCost = (value) => {
    if (!selectedPlan) return;
    const unitAmount = amount(value);
    const expenseIndex = selectedPlan.expenses.findIndex(isAccommodationExpense);

    if (expenseIndex === -1) {
      updatePlan({
        expenses: [
          normalizeProductionExpense({ ...DEFAULT_PRODUCTION_EXPENSES[0], unitAmount }),
          ...selectedPlan.expenses,
        ],
      });
      return;
    }

    updatePlan({
      expenses: selectedPlan.expenses.map((line, index) => (
        index === expenseIndex
          ? normalizeProductionExpense({
            ...line,
            key: "accommodation",
            label: line.label || "Hébergement gîte",
            category: line.category || "Hébergement",
            unitAmount,
          })
          : line
      )),
    });
  };

  const removeExpense = (expenseIndex) => {
    if (!selectedPlan) return;
    updatePlan({ expenses: selectedPlan.expenses.filter((_, index) => index !== expenseIndex) });
  };

  const setSessionCount = (value) => {
    if (!selectedPlan) return;
    const target = Math.max(1, Math.round(amount(value)));
    if (target === sessions.length) return;
    if (target > sessions.length) {
      const additions = Array.from({ length: target - sessions.length }, () => ({
        startDate: "",
        endDate: "",
        childCount: amount(selectedPlan.childCount),
      }));
      updatePlan({ sessions: [...sessions, ...additions] });
    } else {
      updatePlan({ sessions: sessions.slice(0, target) });
    }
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

  const setPlanChildCount = (value) => {
    if (!selectedPlan) return;
    const childCount = amount(value);
    updatePlan({
      childCount,
      sessions: sessions.map((session, index) => (
        index === 0 ? { ...session, childCount } : session
      )),
    });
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
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTIONS.ACCOUNTING_REPORTS, PRODUCTION_REPORT_ID);
      const saved = (await transaction.get(ref)).data()?.production || DEFAULT_PRODUCTION;
      const merged = new Map((saved.plans || []).map((plan) => [plan.id, plan]));
      for (const plan of plans) {
        const previous = merged.get(plan.id);
        const changing = placement?.id === plan.id;
        if (previous?.removedFromProduction) {
          if (changing) throw new Error("Ce plan a été retiré de Production. Actualise la page.");
          continue;
        }
        merged.set(plan.id, {
          ...plan,
          linkedStayId: previous?.linkedStayId || "",
          planningStatus: changing ? placement.status : previous ? (previous.planningStatus || "") : (plan.planningStatus || "idea"),
        });
      }
      const result = { ...saved, selectedPlanId, plans: [...merged.values()] };
      transaction.set(ref, { production: result, updatedAt: serverTimestamp() }, { merge: true });
      return result;
    });
    setProduction(next);
  };

  async function saveProduction(placement) {
    setSavingPlan(true);
    setStatus("Enregistrement…");
    try {
      await persistProduction(placement);
      setStatus(placement?.status === "validated" ? "Séjour ajouté au récap saisons."
        : placement ? "Séjour remis en réflexion." : "Module production enregistré.");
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

  const openCreateModal = () => {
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
    setCreateModalContext({
      planId: id,
      previousSelectedPlanId: selectedPlanId,
      previousView: view,
    });
    writePlans([...plans, newPlan], id);
    setWizardStep(0);
    setWizardError("");
    setShowCreateModal(true);
    setView("plan");
  };

  const cancelCreateModal = () => {
    const draftId = createModalContext?.planId;
    const nextPlans = draftId ? plans.filter((plan) => plan.id !== draftId) : plans;
    const previousSelectedId = createModalContext?.previousSelectedPlanId;
    const nextSelectedId = nextPlans.some((plan) => plan.id === previousSelectedId)
      ? previousSelectedId
      : (nextPlans[0]?.id || "");

    writePlans(nextPlans, nextSelectedId);
    setView(createModalContext?.previousView || "ideas");
    setShowCreateModal(false);
    setCreateModalContext(null);
    setWizardError("");
  };

  const validateWizardStep = (step) => {
    if (!selectedPlan) return "Le brouillon du séjour est introuvable.";
    if (step === 0 && !String(selectedPlan.name || "").trim()) return "Renseigne le nom du séjour.";
    if (step === 1 && selectedPlan.sessions.some((date) => date.startDate && date.endDate && !isDatedStaySession(date))) {
      return "Vérifie l’ordre des dates de début et de fin.";
    }
    return "";
  };

  const goToNextWizardStep = () => {
    const error = validateWizardStep(safeWizardStep);
    if (error) {
      setWizardError(error);
      return;
    }
    setWizardError("");
    setWizardStep(Math.min(safeWizardStep + 1, wizardSteps.length - 1));
  };

  const finishCreateModal = async () => {
    for (const step of [0, 1]) {
      const error = validateWizardStep(step);
      if (error) {
        setWizardStep(step);
        setWizardError(error);
        return;
      }
    }

    setSavingWizard(true);
    setWizardError("");
    try {
      await persistProduction();
      setShowCreateModal(false);
      setCreateModalContext(null);
      setView("ideas");
      setStatus(`Séjour « ${selectedPlan.name} » créé et enregistré.`);
    } catch (error) {
      setWizardError(`Enregistrement impossible : ${error?.message || "erreur inconnue"}`);
    } finally {
      setSavingWizard(false);
    }
  };

  const openPlan = (planId) => {
    setProduction((previous) => ({ ...previous, selectedPlanId: planId }));
    setFromTracking(view === "tracking");
    setView("plan");
  };

  if (loading || catalog.loading) {
    return (
      <div className="dash-page production-page">
        <section className="dash-section"><p className="dash-muted">Chargement du module de production...</p></section>
      </div>
    );
  }

  /* ─── Shared budget section renderers (used in both the tabs and the
     creation wizard, so the wizard covers the whole budget) ─────────── */
  const renderIdentitySection = () => (
    <div className="production-form-grid production-form-grid-3">
      <label><span>Nom du séjour</span><input value={selectedPlan.name || ""} placeholder="ex : Colo Surf Camp" onChange={(event) => updatePlan({ name: event.target.value })} /></label>
      <label>
        <span>Type de séjour</span>
        <select value={productionStayType(selectedPlan)} onChange={(event) => updatePlan({ stayType: event.target.value })}>
          <option value="">Type à préciser</option>
          {PRODUCTION_STAY_TYPES.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
        </select>
      </label>
      <label><span>Code séjour</span><input value={selectedPlan.stayCode || ""} placeholder="ex : ABC" onChange={(event) => updatePlan({ stayCode: event.target.value })} /></label>
      <label><span>Lieu</span><input value={selectedPlan.location || ""} placeholder="ex : Dax, Landes" onChange={(event) => updatePlan({ location: event.target.value })} /></label>
      <label>
        <span>{!accommodationExpense || accommodationExpense.unit === "fixed" ? "Prix total de l’hébergement" : "Tarif unitaire de l’hébergement"}</span>
        <input type="number" step="0.01" min="0" placeholder="ex : 8 550" value={accommodationCost || ""} onChange={(event) => setAccommodationCost(event.target.value)} />
        <small className="production-field-hint">L’unité de calcul se règle dans le tableau des dépenses.</small>
      </label>
      <label>
        <span>Couleur (récap saisons)</span>
        <input
          type="color"
          className="production-color-input"
          value={selectedPlan.color || categoryColor(selectedPlan.name || selectedPlan.id)}
          onChange={(event) => updatePlan({ color: event.target.value })}
        />
        <small className="production-field-hint">Sert à repérer ce séjour dans le récap saisons.</small>
      </label>
    </div>
  );

  const renderCapacitySection = () => (
    <>
      <div className="production-form-grid production-form-grid-3">
        <label>
          <span>Nombre d'enfants en S1</span>
          <input type="number" step="1" min="0" placeholder="ex : 30" value={selectedPlan.childCount || ""} onChange={(event) => setPlanChildCount(event.target.value)} />
          <small className="production-field-hint">Chaque autre session peut avoir son propre effectif dans la section Semaines.</small>
        </label>
        <label>
          <span>Capacité max (enfants)</span>
          <input type="number" step="1" min="0" placeholder="ex : 35" value={selectedPlan.maxChildren || ""} onChange={(event) => updatePlan({ maxChildren: amount(event.target.value) })} />
          <small className="production-field-hint">Le maximum que le lieu peut accueillir, pour info.</small>
        </label>
        <label>
          <span>Recettes complémentaires</span>
          <input type="number" step="0.01" min="0" placeholder="ex : 0" value={selectedPlan.extraRevenue || ""} onChange={(event) => updatePlan({ extraRevenue: amount(event.target.value) })} />
          <small className="production-field-hint">Subventions, sponsors ou autres revenus hors prix de vente.</small>
        </label>
      </div>
      <div className="production-age-chips">
        {AGE_GROUP_OPTIONS.map((age) => (
          <button
            type="button"
            key={age}
            className={(selectedPlan.ageGroups || []).includes(age) ? "is-active" : ""}
            onClick={() => toggleAgeGroup(age)}
          >
            {age}
          </button>
        ))}
      </div>
    </>
  );

  const renderWeeksSection = () => (
    <>
      <div className="production-form-grid production-form-grid-3">
        <label>
          <span>Nombre de séjours</span>
          <input type="number" min="1" step="1" value={sessions.length} onChange={(event) => setSessionCount(event.target.value)} />
          <small className="production-field-hint">S1 fixe la durée. Pour les suivants, renseigne uniquement leur date de début.</small>
        </label>
        <label>
          <span>Durée calculée depuis S1</span>
          <input readOnly value={`${selectedPlan.days || 0} jour${selectedPlan.days > 1 ? "s" : ""} · ${selectedPlan.nights || 0} nuit${selectedPlan.nights > 1 ? "s" : ""}`} />
          <small className="production-field-hint">Cette durée est automatiquement appliquée à tous les séjours.</small>
        </label>
      </div>
      <div className="production-session-list">
        {sessions.map((session, index) => (
          <div className="production-session-row" key={index}>
            <span className="production-session-label">S{index + 1}</span>
            <label><span>Début</span><input type="date" value={session.startDate || ""} onChange={(event) => updateSession(index, { startDate: event.target.value })} /></label>
            {index === 0 ? (
              <label><span>Fin</span><input type="date" min={session.startDate || undefined} value={session.endDate || ""} onChange={(event) => updateSession(index, { endDate: event.target.value })} /></label>
            ) : (
              <div className={`production-session-end${session.endDate ? "" : " is-pending"}`}>
                <span>Fin calculée</span>
                <strong>{session.endDate ? formatFr(session.endDate) : "Après la saisie du début"}</strong>
              </div>
            )}
            <label>
              <span>Enfants</span>
              <input
                type="number"
                min="0"
                step="1"
                value={sessionChildCount(selectedPlan, session) || ""}
                onChange={(event) => setSessionChildCount(index, event.target.value)}
              />
            </label>
            <button type="button" className="production-session-remove" onClick={() => removeSession(index)} disabled={sessions.length <= 1} title="Retirer ce séjour">×</button>
          </div>
        ))}
        <button type="button" className="dash-btn dash-btn-secondary" onClick={addSession}>+ Ajouter un séjour</button>
      </div>
    </>
  );

  const renderMealPlanSection = () => (
    <div className="production-form-grid production-form-grid-2">
      <label>
        <span>Formule</span>
        <select value={selectedPlan.mealPlan || "full"} onChange={(event) => setMealPlan(event.target.value)}>
          <option value="full">Pension complète</option>
          <option value="autogestion">Auto-gestion</option>
        </select>
      </label>
      <label><span>Note</span><input readOnly value={selectedPlan.mealPlan === "autogestion" ? "Budget nourriture dans l'onglet dédié" : "Repas inclus, pas de suivi nourriture séparé"} /></label>
    </div>
  );

  const renderRhSection = () => (
    <>
      <div className="production-subsection-head">
        <h4>Simulation RH</h4>
        <div className="production-toggle-group">
          <button
            type="button"
            className={selectedPlan.animatorStaffingMode !== "ratio" ? "is-active" : ""}
            onClick={() => updatePlan({ animatorStaffingMode: "manual" })}
          >
            Manuel
          </button>
          <button
            type="button"
            className={selectedPlan.animatorStaffingMode === "ratio" ? "is-active" : ""}
            onClick={() => updatePlan({ animatorStaffingMode: "ratio" })}
          >
            Quota
          </button>
        </div>
      </div>
      <div className="production-form-grid production-form-grid-3">
        <label><span>Nombre DS</span><input type="number" step="1" min="0" placeholder="ex : 1" value={selectedPlan.directorCount || ""} onChange={(event) => updatePlan({ directorCount: amount(event.target.value) })} /></label>
        <label><span>Salaire DS net / jour</span><input type="number" step="0.01" min="0" placeholder="ex : 90" value={selectedPlan.directorNetDay || ""} onChange={(event) => updatePlan({ directorNetDay: amount(event.target.value) })} /></label>
        {selectedPlan.animatorStaffingMode === "ratio" ? (
          <label>
            <span>1 animateur pour ___ enfants</span>
            <input type="number" step="1" min="1" value={selectedPlan.animatorRatio ?? 8} onChange={(event) => updatePlan({ animatorRatio: amount(event.target.value) })} />
          </label>
        ) : (
          <label><span>Nombre anims</span><input type="number" step="1" min="0" placeholder="ex : 4" value={selectedPlan.animatorCount || ""} onChange={(event) => updatePlan({ animatorCount: amount(event.target.value) })} /></label>
        )}
        <label><span>Salaire anim net / jour</span><input type="number" step="0.01" min="0" placeholder="ex : 60" value={selectedPlan.animatorNetDay || ""} onChange={(event) => updatePlan({ animatorNetDay: amount(event.target.value) })} /></label>
        <label>
          <span>Coefficient chargé</span>
          <input type="number" step="0.01" min="1" value={selectedPlan.staffCostMultiplier ?? 1.35} onChange={(event) => updatePlan({ staffCostMultiplier: amount(event.target.value) })} />
          <small className="production-field-hint">Multiplie le salaire net pour estimer le coût employeur (1,35 = +35 % de charges).</small>
        </label>
        {selectedPlan.animatorStaffingMode === "ratio" && (
          <label>
            <span>Nombre d'animateurs (calculé)</span>
            <input readOnly value={`${amount(selectedPlan.childCount)} enfants ÷ ${amount(selectedPlan.animatorRatio || 8)} = ${computed.animatorCount} animateur${computed.animatorCount > 1 ? "s" : ""}`} />
          </label>
        )}
      </div>
      <div className="production-rh-detail-grid">
        <table className="production-mini-table">
          <thead>
            <tr><th>Poste</th><th>Calcul net</th><th>Net</th><th>Chargé</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>Direction</td>
              <td>{amount(selectedPlan.directorCount)} DS × {selectedPlan.days} j × {currency(selectedPlan.directorNetDay)}</td>
              <td>{currency(simulatedDirectorNet)}</td>
              <td>{currency(simulatedDirectorNet * amount(selectedPlan.staffCostMultiplier || 1))}</td>
            </tr>
            <tr>
              <td>Animation</td>
              <td>{computed.animatorCount} anims × {selectedPlan.days} j × {currency(selectedPlan.animatorNetDay)}</td>
              <td>{currency(simulatedAnimatorNet)}</td>
              <td>{currency(simulatedAnimatorNet * amount(selectedPlan.staffCostMultiplier || 1))}</td>
            </tr>
            <tr className="total">
              <td>Total simulation</td>
              <td>Coefficient chargé {amount(selectedPlan.staffCostMultiplier || 1).toFixed(2)}</td>
              <td>{currency(simulatedNet)}</td>
              <td>{currency(computed.simulatedStaffCost)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="production-rh-summary">
        <div><span>Coût RH simulé (chargé)</span><strong>{currency(computed.simulatedStaffCost)}</strong></div>
        <div><span>Dont charges patronales</span><strong>{currency(simulatedCharges)}</strong></div>
      </div>
    </>
  );

  const renderFoodSection = () => (
    <>
      <div className="production-form-grid production-form-grid-3">
        <label><span>Repas / jour</span><input type="number" step="1" min="0" value={selectedPlan.mealsPerDay ?? 3} onChange={(event) => updatePlan({ mealsPerDay: amount(event.target.value) })} /></label>
        <label><span>Coût / repas / personne</span><input type="number" step="0.01" min="0" placeholder="ex : 8" value={selectedPlan.mealCostPerPerson || ""} onChange={(event) => updatePlan({ mealCostPerPerson: amount(event.target.value) })} /></label>
        <label><span>Personnes concernées</span><input readOnly value={`${amount(selectedPlan.childCount)} enfants + ${computed.staffCount} staff = ${amount(selectedPlan.childCount) + computed.staffCount}`} /></label>
      </div>
      <div className="production-rh-summary">
        <div>
          <span>Formule</span>
          <strong>{amount(selectedPlan.mealsPerDay)} repas × {selectedPlan.days} j × {amount(selectedPlan.childCount) + computed.staffCount} pers. × {currency(selectedPlan.mealCostPerPerson)}</strong>
        </div>
        <div><span>Coût nourriture total</span><strong>{currency(computed.foodCost)}</strong></div>
      </div>
    </>
  );

  const renderExpensesSection = () => (
    <>
      <div className="production-card-head" style={{ padding: "0 0 12px" }}>
        <div />
        <div className="accounting-actions">
          <button type="button" className="dash-btn dash-btn-secondary" onClick={addDefaultExpenses}>Ajouter le modèle EVCC</button>
          <button type="button" className="dash-btn dash-btn-secondary" onClick={addExpense}>Ajouter un poste</button>
        </div>
      </div>
      <div className="production-table-wrap">
        <table className="production-table production-spreadsheet">
          <thead>
            <tr>
              <th>Intitulé</th>
              <th>Catégorie</th>
              <th>Unité</th>
              <th>Qté</th>
              <th>Prix unit.</th>
              <th>Calcul</th>
              <th>Total ligne</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {computed.expenseRows.map((line, index) => (
              <tr key={index}>
                <td><input className="production-text-input" value={line.label || ""} placeholder="ex: Hébergement, activités..." onChange={(event) => updateExpense(index, { label: event.target.value })} /></td>
                <td>
                  <div className="production-category-cell">
                    <span className="production-cat-dot" style={{ background: categoryColor(line.category) }} />
                    <input className="production-text-input" value={line.category || ""} placeholder="Catégorie" onChange={(event) => updateExpense(index, { category: event.target.value })} />
                  </div>
                </td>
                <td>
                  <select value={line.unit || "fixed"} onChange={(event) => updateExpense(index, { unit: event.target.value })}>
                    {PRODUCTION_UNITS.map((unit) => <option key={unit.key} value={unit.key}>{unit.label}</option>)}
                  </select>
                </td>
                <td><input className="production-number-input" type="number" step="0.01" value={line.quantity ?? 1} onChange={(event) => updateExpense(index, { quantity: amount(event.target.value) })} /></td>
                <td><input className="production-number-input" type="number" step="0.01" value={line.unitAmount ?? 0} onChange={(event) => updateExpense(index, { unitAmount: amount(event.target.value) })} /></td>
                <td className="production-formula-cell">{line.formula}</td>
                <td><strong>{currency(line.total)}</strong></td>
                <td><button type="button" className="accounting-table-remove" onClick={() => removeExpense(index)}>Supprimer</button></td>
              </tr>
            ))}
            {computed.calculatedExpenseRows.map((line) => (
              <tr className="production-system-expense" key={line.key}>
                <td>
                  <strong>{line.label}</strong>
                  <small>Calcul automatique</small>
                </td>
                <td>
                  <div className="production-category-cell">
                    <span className="production-cat-dot" style={{ background: categoryColor(line.category) }} />
                    <strong>{line.category}</strong>
                  </div>
                </td>
                <td><span className="production-system-badge">Calculé</span></td>
                <td>—</td>
                <td>—</td>
                <td className="production-formula-cell">{line.formula}</td>
                <td><strong>{currency(line.total)}</strong></td>
                <td><span className="production-system-badge">Auto</span></td>
              </tr>
            ))}
            <tr className="total">
              <td colSpan="6">Total des dépenses</td>
              <td>{currency(computed.totalExpenses)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="production-line-sums">
        <h4>Somme par intitulé</h4>
        <div>
          {computed.allExpenseRows.map((line, index) => (
            <span key={line.key || `${line.label}-${index}`}>
              <strong>{line.label || "Sans intitulé"}</strong>
              {currency(line.total)}
            </span>
          ))}
        </div>
      </div>
    </>
  );

  const renderPricingSection = () => (
    <>
      <div className="production-form-grid production-form-grid-2">
        <label>
          <span>Prix du séjour / enfant (hors transport)</span>
          <input type="number" step="0.01" min="0" placeholder="ex : 250" value={selectedPlan.pricePerChild || ""} onChange={(event) => updatePlan({ pricePerChild: amount(event.target.value) })} />
          <small className="production-field-hint">Recettes et marge du séjour. Le transport a son propre onglet.</small>
        </label>
        <label>
          <span>Prix affiché / enfant</span>
          <input type="number" step="0.01" min="0" placeholder={String(selectedPlan.pricePerChild || "")} value={selectedPlan.catalogPricePerChild || ""} onChange={(event) => updatePlan({ catalogPricePerChild: amount(event.target.value) })} />
          <small className="production-field-hint">Facultatif. Ce prix est utilisé lors de la publication de la fiche séjour.</small>
        </label>
      </div>
      <div className="production-price-tiers">
        {PRICE_TIERS.map((tier) => {
          const price = priceForMargin(computed, tier.rate);
          const isActive = Math.abs(price - amount(selectedPlan.pricePerChild)) < 0.01;
          return (
            <div className={`production-price-tier ${isActive ? "is-active" : ""}`} key={tier.key}>
              <span>{tier.label}</span>
              <strong>{currency(price)}</strong>
              <small>marge visée {(tier.rate * 100).toFixed(0)} %</small>
              <button type="button" className="dash-btn dash-btn-secondary" onClick={() => updatePlan({ pricePerChild: price })}>
                Utiliser
              </button>
            </div>
          );
        })}
      </div>
      <div className="production-breakeven-badge">
        <IconTarget />
        <span>
          {breakEvenChildren != null
            ? `Seuil de rentabilité : ${breakEvenChildren} enfants (marge ≥ 0 €)`
            : "Seuil de rentabilité non atteint sur la plage testée (jusqu'à 200 enfants)"}
        </span>
      </div>
    </>
  );

  return (
    <div className="dash-page production-page">
      <header className="dash-page-header-row">
        <div className="dash-page-header">
          <h1>Production de séjour</h1>
          <p>Prépare les idées de séjour et retrouve le calendrier des projets validés.</p>
        </div>
        <div className="accounting-actions">
          {view !== "plan" && <button type="button" className="dash-btn dash-btn-primary" onClick={openCreateModal}>+ Nouvelle idée</button>}
          {(view === "plan" || view === "seasons") && <button type="button" className="dash-btn" disabled={savingPlan} onClick={() => saveProduction()}>Enregistrer</button>}
        </div>
      </header>
      {view === "plan" ? (
        <button type="button" className="mb-4 inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-[#9c2a59] hover:underline" disabled={savingPlan} onClick={() => setView(fromTracking ? "tracking" : selectedIsValidated ? "seasons" : "ideas")}>
          ← {fromTracking ? "Suivi des séjours" : selectedIsValidated ? "Récap saisons" : "Séjours en réflexion"}
        </button>
      ) : (
        <nav className="production-view-switcher mb-5 w-fit max-w-full flex-wrap" aria-label="Vues de Production">
          <button type="button" aria-current={view === "ideas" ? "page" : undefined} className={view === "ideas" ? "is-active" : ""} onClick={() => setView("ideas")}>
            Séjours en réflexion <span className="ml-1 text-xs tabular-nums">{ideas.length}</span>
          </button>
          <button type="button" aria-current={view === "seasons" ? "page" : undefined} className={view === "seasons" ? "is-active" : ""} onClick={() => setView("seasons")}>
            Récap saisons <span className="ml-1 text-xs tabular-nums">{validatedPlans.length}</span>
          </button>
          <button type="button" aria-current={view === "tracking" ? "page" : undefined} className={view === "tracking" ? "is-active" : ""} onClick={() => setView("tracking")}>
            Suivi des séjours
          </button>
        </nav>
      )}
      {status && <p className="accounting-status" role="status">{status}</p>}
      {lifecycle && <StayLifecycleDialog request={lifecycle} onClose={() => setLifecycle(null)} onConfirm={confirmLifecycle} />}

      {showCreateModal && selectedPlan && portalMounted && createPortal(
        <div className="dash-modal-backdrop">
          <div className="dash-modal-card dash-modal-lg" onClick={(event) => event.stopPropagation()}>
            <div className="dash-modal-header">
              <h3>Nouveau séjour — {currentWizardStep.label} ({safeWizardStep + 1}/{wizardSteps.length})</h3>
              <button type="button" className="dash-btn dash-btn-secondary" onClick={cancelCreateModal} disabled={savingWizard}>Annuler</button>
            </div>
            <div className="dash-modal-body">
              <div className="production-wizard-recap">
                <span>Recettes <strong>{currency(computed.revenue)}</strong></span>
                <span>Dépenses totales <strong>{currency(computed.totalExpenses)}</strong></span>
                <span>Marge <strong className={computed.margin >= 0 ? "production-margin-positive" : "production-margin-negative"}>{currency(computed.margin)} ({computed.marginRate.toFixed(1)} %)</strong></span>
              </div>
              {wizardError && <p className="production-wizard-error" role="alert">{wizardError}</p>}
              {currentWizardStep.key === "identity" && (
                <>
                  {renderIdentitySection()}
                  <div className="production-subsection-head"><h4>Capacité</h4></div>
                  {renderCapacitySection()}
                </>
              )}
              {currentWizardStep.key === "weeks" && (
                <>
                  {renderWeeksSection()}
                  {renderMealPlanSection()}
                  {renderRhSection()}
                </>
              )}
              {currentWizardStep.key === "expenses" && (
                <>
                  {selectedPlan.mealPlan === "autogestion" && (
                    <>
                      <div className="production-subsection-head"><h4>Nourriture</h4></div>
                      {renderFoodSection()}
                    </>
                  )}
                  <div className="production-subsection-head"><h4>Dépenses</h4></div>
                  {renderExpensesSection()}
                </>
              )}
              {currentWizardStep.key === "pricing" && renderPricingSection()}
            </div>
            <div className="dash-modal-actions production-wizard-actions">
              {safeWizardStep > 0 && (
                <button type="button" className="dash-btn dash-btn-secondary" onClick={() => { setWizardError(""); setWizardStep(safeWizardStep - 1); }} disabled={savingWizard}>Précédent</button>
              )}
              <button type="button" className="dash-btn dash-btn-secondary" onClick={finishCreateModal} disabled={savingWizard}>{savingWizard ? "Enregistrement…" : "Enregistrer le brouillon"}</button>
              {safeWizardStep < wizardSteps.length - 1 && (
                <button type="button" className="dash-btn" onClick={goToNextWizardStep} disabled={savingWizard}>Suivant</button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {view === "ideas" ? <ProductionIdeas plans={ideas} onOpen={openPlan} /> : view === "tracking" ? (
        <ProductionStayTracking plans={plans} staysByPlan={staysByPlan} catalog={catalog}
          canOpenOperations={isAdmin || SESSION_DASHBOARD_SECTIONS.some((section) => sections.includes(section))} onOpen={openPlan} />
      ) : view === "seasons" ? (
        <div className="production-seasons-recap">
          <section>
            <h2 className="text-xl font-bold text-[#24173D]">Séjours validés</h2>
            <p className="mt-1 text-sm text-[#6b5c7b]">Le calendrier affiche les sessions dont les dates sont fixées.</p>
          </section>
          {!validatedPlans.length && <EmptyState title="Aucun séjour validé">Valide un plan depuis les séjours en réflexion pour le retrouver ici.</EmptyState>}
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
            <button type="button" className="dash-btn" onClick={openCreateModal}>+ Nouveau séjour</button>
          </div>
        </div>
      ) : (
        <fieldset disabled={savingPlan} className="production-main min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e7dcec] bg-white p-4 shadow-sm sm:p-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words text-xl font-bold text-[#24173D] sm:text-2xl">{selectedPlan.name || "Séjour sans nom"}</h2>
                <Badge tone={selectedIsValidated ? "success" : "neutral"}>{selectedIsValidated ? "Validé en Production" : "En réflexion"}</Badge>
              </div>
              <p className="mt-1 text-sm text-[#6b5c7b]">{selectedIsValidated ? "Figure dans le récap saisons." : "Valide le plan quand tu veux l’ajouter au récap saisons."}</p>
            </div>
            <button type="button" className={"dash-btn " + (selectedIsValidated ? "dash-btn-secondary" : "dash-btn-primary")} onClick={togglePlanningStatus}>
              {selectedIsValidated ? "Remettre en réflexion" : "Valider le séjour"}
            </button>
          </div>

          <nav className="production-tabs" aria-label="Sections production">
            {visibleTabs.map((tab) => (
              <button
                type="button"
                key={tab.key}
                className={activeTab === tab.key ? "is-active" : ""}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <section className="dash-metrics-grid production-kpis">
            <article className="dash-card dash-card-green">
              <div className="dash-card-icon dash-card-icon-green"><IconCoins /></div>
              <p>Recettes séjour</p>
              <strong>{currency(computed.revenue)}</strong>
              <span className="production-kpi-sub">hors transport</span>
            </article>
            <article className={`dash-card production-margin-card ${computed.margin >= 0 ? "is-positive" : "is-negative"}`}>
              <div className="dash-card-icon"><IconTrend up={computed.margin >= 0} /></div>
              <p>Marge séjour</p>
              <strong>{currency(computed.margin)}</strong>
              <span className="production-kpi-sub">{computed.marginRate.toFixed(1)} % de marge</span>
            </article>
            <article className={`dash-card production-margin-card ${transportComputed.margin >= 0 ? "is-positive" : "is-negative"}`}>
              <div className="dash-card-icon"><IconTrend up={transportComputed.margin >= 0} /></div>
              <p>Marge transport</p>
              <strong>{currency(transportComputed.margin)}</strong>
              <span className="production-kpi-sub">{transportComputed.travelers} enfant{transportComputed.travelers > 1 ? "s" : ""} transporté{transportComputed.travelers > 1 ? "s" : ""}</span>
            </article>
            <article className="dash-card dash-card-pink">
              <div className="dash-card-icon dash-card-icon-pink"><IconTarget /></div>
              <p>Prix conseillé (marge 12 %)</p>
              <strong>{currency(recommendedPrice)}</strong>
              <span className="production-kpi-sub">Équilibre : {currency(computed.breakEvenPrice)}</span>
            </article>
          </section>

          <section className={activeTab === "assumptions" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Séjour & RH</h3>
                <p>Identité, semaines, capacité et RH de la simulation.</p>
              </div>
              <div className="accounting-actions">
                <button type="button" className="dash-btn dash-btn-secondary" onClick={duplicatePlan}>Dupliquer</button>
                <button type="button" className="dash-btn dash-btn-secondary" onClick={() => deletePlanById(selectedPlan.id)}>Supprimer</button>
              </div>
            </div>

            {renderIdentitySection()}

            <div className="production-subsection-head">
              <h4>Capacité</h4>
            </div>
            {renderCapacitySection()}

            <div className="production-subsection-head">
              <h4>Semaines du séjour</h4>
              <span className="production-session-summary">
                Ouverture {openDate || "-"} · Clôture {closeDate || "-"}
              </span>
            </div>
            {renderWeeksSection()}

            <div className="production-subsection-head">
              <h4>Restauration</h4>
            </div>
            {renderMealPlanSection()}

            {renderRhSection()}
          </section>

          <section className={activeTab === "food" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Nourriture (auto-gestion)</h3>
                <p>Budget nourriture calculé automatiquement et ajouté à la synthèse et à la marge.</p>
              </div>
            </div>
            {renderFoodSection()}
          </section>

          <section className={activeTab === "expenses" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Tableau des dépenses</h3>
                <p>Tous les coûts du séjour au même endroit : hébergement, postes éditables, nourriture et RH calculés automatiquement.</p>
              </div>
            </div>
            {renderExpensesSection()}
          </section>

          <section className={activeTab === "summary" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Synthèse par catégorie</h3>
                <p>Lecture rapide pour voir ce qui pèse vraiment dans la marge du séjour. Se met à jour automatiquement selon le RH, les quotas, la nourriture et les dépenses.</p>
              </div>
              <strong>{currency(computed.totalExpenses)}</strong>
            </div>
            <div className="production-bar-chart">
              {computed.categories.map((category) => {
                const percent = computed.totalExpenses > 0 ? (amount(category.total) / computed.totalExpenses) * 100 : 0;
                const color = categoryColor(category.label);
                return (
                  <div className="production-bar-row" key={category.label}>
                    <span className="production-bar-label">{category.label}</span>
                    <div className="production-bar-track">
                      <div className="production-bar-fill" style={{ width: `${Math.min(percent, 100)}%`, background: color }} />
                    </div>
                    <span className="production-bar-value">{currency(category.total)}</span>
                    <span className="production-bar-percent">{percent.toFixed(1)} %</span>
                  </div>
                );
              })}
            </div>
            <label className="production-notes">
              <span>Notes de production</span>
              <textarea value={selectedPlan.notes || ""} onChange={(event) => updatePlan({ notes: event.target.value })} />
            </label>
          </section>

          <section className={activeTab === "profitability" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Rentabilité & prix de vente</h3>
                <p>Fixe le prix ici. Trois repères de marge, puis le seuil de rentabilité et un tableau précis par effectif — tout se recalcule automatiquement selon le RH, les quotas, la nourriture et le nombre de jours.</p>
              </div>
            </div>
            {renderPricingSection()}
            <div className="production-form-grid production-form-grid-3">
              <label><span>De (enfants)</span><input type="number" step="1" min="0" value={sensitivityStart} onChange={(event) => setSensitivityRange((previous) => ({ ...previous, start: amount(event.target.value) }))} /></label>
              <label><span>À (enfants)</span><input type="number" step="1" min="0" value={sensitivityEnd} onChange={(event) => setSensitivityRange((previous) => ({ ...previous, end: amount(event.target.value) }))} /></label>
              <label><span>Pas</span><input type="number" step="1" min="1" value={sensitivityStep} onChange={(event) => setSensitivityRange((previous) => ({ ...previous, step: amount(event.target.value) }))} /></label>
            </div>
            <div className="production-rh-detail-grid">
              <table className="production-mini-table">
                <thead>
                  <tr><th>Enfants</th><th>Recettes</th><th>Dépenses (dont RH)</th><th>Marge</th><th>Taux</th></tr>
                </thead>
                <tbody>
                  {sensitivityRows.map((row) => {
                    const isCurrent = row.childCount === amount(selectedPlan.childCount);
                    const isBreakEven = breakEvenChildren != null && row.childCount === breakEvenChildren;
                    return (
                      <tr key={row.childCount} className={isCurrent || isBreakEven ? "total" : ""}>
                        <td>
                          {row.childCount}
                          {isCurrent && " (actuel)"}
                          {isBreakEven && " (seuil)"}
                        </td>
                        <td>{currency(row.revenue)}</td>
                        <td>{currency(row.totalExpenses)}</td>
                        <td className={row.margin >= 0 ? "production-margin-positive" : "production-margin-negative"}>{currency(row.margin)}</td>
                        <td>{row.marginRate.toFixed(1)} %</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className={activeTab === "transport" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Transport des enfants</h3>
                <p>Un budget à part : le prix transport payé par les familles d’un côté, les billets et les accompagnateurs de l’autre. Il ne touche pas la marge du séjour. Calcul pour la première session ({computed.childCount} enfants).</p>
              </div>
            </div>
            <div className="production-form-grid production-form-grid-3">
              <label>
                <span>Enfants qui prennent le transport (%)</span>
                <input type="number" step="1" min="0" max="100" value={selectedPlan.transport.travelerShare} onChange={(event) => updateTransport({ travelerShare: amount(event.target.value) })} />
                <small className="production-field-hint">Les autres arrivent sur place.</small>
              </label>
              <label>
                <span>Prix transport payé / enfant (€, aller-retour)</span>
                <input type="number" step="0.01" min="0" placeholder={averageStationPrice ? String(averageStationPrice) : "ex : 120"} value={selectedPlan.transport.pricePerTraveler || ""} onChange={(event) => updateTransport({ pricePerTraveler: amount(event.target.value) })} />
                {averageStationPrice > 0 && amount(selectedPlan.transport.pricePerTraveler) !== averageStationPrice && (
                  <button type="button" className="production-link-button production-field-hint" onClick={() => updateTransport({ pricePerTraveler: averageStationPrice })}>
                    Utiliser le prix moyen des gares de la fiche : {currency(averageStationPrice)}
                  </button>
                )}
              </label>
              <label>
                <span>Coût des billets / enfant (€, aller-retour)</span>
                <input type="number" step="0.01" min="0" placeholder="ex : 70" value={selectedPlan.transport.ticketCostPerTraveler || ""} onChange={(event) => updateTransport({ ticketCostPerTraveler: amount(event.target.value) })} />
              </label>
              <label>
                <span>Accompagnateurs (convoyeurs)</span>
                <input type="number" step="1" min="0" value={selectedPlan.transport.escortCount} onChange={(event) => updateTransport({ escortCount: amount(event.target.value) })} />
              </label>
              <label>
                <span>Coût par accompagnateur (€, billets + défraiement)</span>
                <input type="number" step="0.01" min="0" placeholder="ex : 180" value={selectedPlan.transport.escortCostEach || ""} onChange={(event) => updateTransport({ escortCostEach: amount(event.target.value) })} />
              </label>
            </div>
            <table className="production-mini-table production-transport-table">
              <tbody>
                <tr><td>Enfants transportés</td><td>{transportComputed.travelers} sur {transportComputed.children}</td></tr>
                <tr><td>Recettes transport</td><td>{currency(transportComputed.revenue)}</td></tr>
                <tr><td>Billets des enfants</td><td>− {currency(transportComputed.ticketCost)}</td></tr>
                <tr><td>Accompagnateurs</td><td>− {currency(transportComputed.escortCost)}</td></tr>
                <tr className="total">
                  <td>Marge transport</td>
                  <td className={transportComputed.margin >= 0 ? "production-margin-positive" : "production-margin-negative"}>
                    {currency(transportComputed.margin)}{transportComputed.revenue > 0 ? ` · ${transportComputed.marginRate.toFixed(1)} %` : ""}
                  </td>
                </tr>
                <tr><td>Prix d’équilibre / enfant transporté</td><td>{currency(transportComputed.breakEvenPrice)}</td></tr>
              </tbody>
            </table>
          </section>

          <section className={activeTab === "publish" ? "production-card" : "production-card production-tab-hidden"}>
            <div className="production-card-head">
              <div>
                <h3>Fiche séjour et publication</h3>
                <p>{linkedStay
                  ? "Fiche liée · " + ({ online: "En ligne", offline: "Hors ligne", archived: "Archivée", draft: "Brouillon" })[linkedVisibility]
                    + (inOperations ? " · En préparation opérationnelle" : "")
                  : "Créez une fiche brouillon pour préparer les textes et les photos, puis choisissez quand la mettre en ligne."}</p>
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
            <div className="production-publish-grid">
              <div>
                <span>Nom</span>
                <strong>{selectedPlan.name || "Nouveau séjour"}</strong>
              </div>
              <div>
                <span>Lieu</span>
                <strong>{selectedPlan.location || "-"}</strong>
              </div>
              <div>
                <span>Semaines</span>
                <strong>{openDate ? sessions.filter(isDatedStaySession).length + " · " + openDate + " → " + closeDate : "Dates à définir"}</strong>
              </div>
              <div>
                <span>Prix à publier</span>
                <strong>{currency(publicPriceFor(selectedPlan))}</strong>
              </div>
              <div>
                <span>Prix d'équilibre</span>
                <strong>{currency(computed.breakEvenPrice)}</strong>
              </div>
              <div>
                <span>Marge actuelle</span>
                <strong className={computed.margin >= 0 ? "finance-paid" : "finance-due"}>{currency(computed.margin)} · {targetMarginRate.toFixed(1)} %</strong>
              </div>
            </div>
            <p className="production-field-hint">La synchronisation reprend les dates et le prix du plan sur la fiche liée. La préparation opérationnelle peut commencer avant l’ouverture des ventes.</p>
          </section>
        </fieldset>
      )}
    </div>
  );
}
