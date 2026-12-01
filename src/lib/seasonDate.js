export function seasonOfDate(value) {
  const match = String(value || "").match(/^(\d{4})-\d{2}-\d{2}/);
  return match ? match[1] : "";
}
