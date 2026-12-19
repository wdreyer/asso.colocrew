import { CHILD_DOCUMENT_ACCESS, SESSION_BUDGET_ACCESS } from "./sessionOperations";
import { EXPENSE_REPORT_ACCESS } from "./expenseReports";
import { SESSION_DASHBOARD_PATH, SESSION_DASHBOARD_SECTIONS, SESSION_DASHBOARD_TABS } from "./dashboardSessions";

export const DASHBOARD_NAV = [
  { label: "Vue d’ensemble", href: "/dashboard", icon: "grid", exact: true, section: "overview" },
  {
    id: "sales",
    group: "Production, vente & marketing",
    icon: "production",
    items: [
      { label: "Production de séjour", href: "/dashboard/production", icon: "production", section: "production" },
      { label: "Séjours en vente", href: "/dashboard/sejours", icon: "sun", section: "stays" },
      { label: "Réservations", href: "/dashboard/reservations", icon: "calendar", section: "reservations" },
      { label: "Campagnes e-mail", href: "/dashboard/campagnes", icon: "mail", section: "campaigns" },
      { label: "Emails familles", href: "/dashboard/communication", icon: "send", section: "communication" },
    ],
  },
  {
    id: "hr",
    group: "Gestion RH",
    icon: "users",
    items: [
      { label: "Vue d’ensemble RH", href: "/dashboard/rh", icon: "users", exact: true, section: "hr" },
      { label: "Équipe", href: "/dashboard/rh/equipe", icon: "team", section: "hr" },
      { label: "Affectations par session", href: "/dashboard/rh/affectations", icon: "calendar", section: "hr" },
      { label: "Contrats & paie", href: "/dashboard/rh/contrats", icon: "contract", section: "hr" },
      { label: "Documents RH", href: "/dashboard/rh/documents", icon: "file", section: "hr" },
      { label: "Comptes équipe", href: "/dashboard/rh/comptes", icon: "key", adminOnly: true },
      { label: "Droits d’accès", href: "/dashboard/rh/acces", icon: "shield", adminOnly: true },
    ],
  },
  {
    id: "operations",
    group: "Opérationnel & pédagogie",
    icon: "calendar",
    items: [
      { label: "Séjours", href: SESSION_DASHBOARD_PATH, icon: "calendar", sections: SESSION_DASHBOARD_SECTIONS },
      { label: "Déroulés de séjour", href: "/dashboard/deroules", icon: "calendar", section: "dayPlans", hideInNav: true },
      { label: "Budgets des séjours", href: "/dashboard/budgets-sejour", icon: "finance", section: SESSION_BUDGET_ACCESS, hideInNav: true },
      { label: "Enfants des séjours", href: "/dashboard/pieces-enfants", icon: "file", section: CHILD_DOCUMENT_ACCESS, hideInNav: true },
      { label: "Convoyages", href: "/dashboard/transport", icon: "transport", section: "transport", hideInNav: true },
      { label: "Fiches de frais", href: "/dashboard/frais", icon: "receipt", section: EXPENSE_REPORT_ACCESS },
      { label: "Finances", href: "/dashboard/finances", icon: "finance", section: "finance" },
      { label: "Archives des saisons", href: "/dashboard/archives", icon: "archive", section: "archives" },
    ],
  },
  {
    id: "site",
    group: "Gestion du site",
    icon: "file",
    items: [
      { label: "Tee-shirts", href: "/dashboard/tee-shirts", icon: "shirt", section: "merch" },
      { label: "Pages du site", href: "/dashboard/pages", icon: "file", section: "pages" },
      { label: "Blog", href: "/dashboard/blog", icon: "file", section: "blog" },
      { label: "Médias", href: "/dashboard/medias", icon: "image", section: "media" },
      { label: "Témoignages", href: "/dashboard/temoignages", icon: "quote", section: "testimonials" },
    ],
  },
];

export const DASHBOARD_GROUPS = DASHBOARD_NAV.filter((entry) => entry.items);
export const HR_NAV_ITEMS = DASHBOARD_GROUPS.find((entry) => entry.id === "hr").items;

const SECTION_LABELS = { hr: "Gestion RH" };

export const DASHBOARD_SECTION_GROUPS = DASHBOARD_NAV.map((entry) => ({
  id: entry.id || entry.section,
  label: entry.group || entry.label,
  sections: [...(entry.items || [entry]).reduce((bySection, item) => {
    if (item.section && !bySection.has(item.section)) {
      bySection.set(item.section, { ...item, label: SECTION_LABELS[item.section] || item.label });
    }
    return bySection;
  }, new Map()).values()],
}));

const knownSections = new Set(DASHBOARD_SECTION_GROUPS.flatMap(({ sections }) => sections.map((item) => item.section)));

// Keep saved links valid and subject to the same permission.
const LEGACY_ROUTES = [
  { href: "/dashboard/acces", adminOnly: true },
  { href: "/dashboard/rh/sejours", section: "hr" },
  { href: "/dashboard/rh/deroules", section: "dayPlans" },
];
const routes = [
  ...DASHBOARD_NAV.flatMap((entry) => entry.items || [entry]),
  ...LEGACY_ROUTES,
].sort((a, b) => b.href.length - a.href.length);

export function effectiveDashboardSections(account) {
  if (account?.status !== "approved" || !account.memberId) return [];
  return Array.isArray(account.dashboardSections)
    ? [...new Set(account.dashboardSections.filter((section) => knownSections.has(section)))]
    : [];
}

export function canOpenDashboardItem(item, isAdmin, sections) {
  return Boolean(item && (isAdmin || (!item.adminOnly && (item.sections ? item.sections.some((section) => sections.includes(section)) : sections.includes(item.section)))));
}

export function dashboardPathMatches(pathname, item) {
  return pathname === item.href || (!item.exact && pathname.startsWith(item.href + "/"));
}

export function canOpenDashboardPath(pathname, isAdmin, sections) {
  if (pathname === "/dashboard") return isAdmin || sections.length > 0;
  if (pathname.startsWith(SESSION_DASHBOARD_PATH + "/")) {
    const [, tabKey = "", ...extra] = pathname.slice(SESSION_DASHBOARD_PATH.length + 1).split("/");
    const tab = SESSION_DASHBOARD_TABS.find((item) => item.key === tabKey);
    if (!tab || extra.length) return false;
    return canOpenDashboardItem(tab.section ? tab : { sections: SESSION_DASHBOARD_SECTIONS }, isAdmin, sections);
  }
  return canOpenDashboardItem(routes.find((item) => dashboardPathMatches(pathname, item)), isAdmin, sections);
}
