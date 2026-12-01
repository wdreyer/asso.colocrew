export function whatsappPhone(value) {
  let phone = String(value || "").trim();
  if (!/^[+\d\s().-]+$/.test(phone) || /\+.*\+/.test(phone)) return "";
  phone = phone.replace(/[\s().-]/g, "");
  if (phone.startsWith("00")) phone = "+" + phone.slice(2);
  if (/^0[1-9]\d{8}$/.test(phone)) phone = "+33" + phone.slice(1);
  if (/^33[1-9]\d{8}$/.test(phone)) phone = "+" + phone;
  phone = phone.replace(/^(\+33)0(?=[1-9]\d{8}$)/, "$1");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : "";
}

export function whatsappMessageLink(phone, text) {
  return "https://wa.me/" + phone.slice(1) + "?text=" + encodeURIComponent(text);
}
