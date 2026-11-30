export const DASHBOARD_NAV = [
  { label: "Vue d’ensemble", href: "/dashboard", icon: "grid", exact: true, section: "overview" },
  {
    id: "sales",
    group: "Production, vente & marketing",
    icon: "production",
    items: [
      { label: "Séjours en vente", href: "/dashboard/sejours", icon: "sun", section: "stays" },
      { label: "Réservations", href: "/dashboard/reservations", icon: "calendar", section: "reservations" },
      { label: "Campagnes e-mail", href: "/dashboard/campagnes", icon: "mail", section: "campaigns" },
      { label: "Emails familles", href: "/dashboard/communication", icon: "send", section: "communication" },
      { label: "Abonnements", href: "/dashboard/abonnements", icon: "subscription", section: "subscriptions" },
      { label: "Tee-shirts", href: "/dashboard/tee-shirts", icon: "shirt", section: "merch" },
      { label: "Pages du site", href: "/dashboard/pages", icon: "file", section: "pages" },
      { label: "Blog", href: "/dashboard/blog", icon: "file", section: "blog" },
      { label: "Médias", href: "/dashboard/medias", icon: "image", section: "media" },
      { label: "Témoignages", href: "/dashboard/temoignages", icon: "quote", section: "testimonials" },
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
      { label: "Séjours & budgets", href: "/dashboard/production", icon: "production", section: "production" },
      { label: "Déroulés de séjour", href: "/dashboard/deroules", icon: "calendar", section: "dayPlans" },
      { label: "Hébergements", href: "/dashboard/hebergements", icon: "home", section: "accommodation" },
      { label: "Convoyages", href: "/dashboard/transport", icon: "transport", section: "transport" },
      { label: "Bénévoles", href: "/dashboard/benevoles", icon: "heart", section: "volunteers" },
      { label: "Finances", href: "/dashboard/finances", icon: "finance", section: "finance" },
      { label: "Archives des saisons", href: "/dashboard/archives", icon: "archive", section: "archives" },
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
  return Boolean(item && (isAdmin || (!item.adminOnly && sections.includes(item.section))));
}

export function dashboardPathMatches(pathname, item) {
  return pathname === item.href || (!item.exact && pathname.startsWith(item.href + "/"));
}

export function canOpenDashboardPath(pathname, isAdmin, sections) {
  if (pathname === "/dashboard") return isAdmin || sections.length > 0;
  return canOpenDashboardItem(routes.find((item) => dashboardPathMatches(pathname, item)), isAdmin, sections);
}
