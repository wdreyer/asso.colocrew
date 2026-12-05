export function stayDateKey(value) {
  const date = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(date) ? date : "";
}

export function isDatedStaySession(session) {
  const start = stayDateKey(session?.startDate);
  const end = stayDateKey(session?.endDate);
  return Boolean(start && end && start <= end);
}

export function stayVisibility(stay) {
  const status = String(stay?.status || "").toLowerCase();
  if (stay?.archived === true || status === "archived") return "archived";
  if (status === "draft" || !(Array.isArray(stay?.dates) && stay.dates.some(isDatedStaySession))) return "draft";
  if (stay?.isOnline === false || ["offline", "hidden"].includes(status)) return "offline";
  return "online";
}

export function stayInOperations(stay) {
  const status = stayVisibility(stay);
  if (status === "archived" || stay?.operationsEnabled === false) return false;
  return status === "online" || status === "offline"
    || (stay?.operationsEnabled === true && Array.isArray(stay.dates) && stay.dates.some(isDatedStaySession));
}
