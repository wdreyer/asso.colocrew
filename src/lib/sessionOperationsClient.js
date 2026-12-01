
import { dashboardFetch } from "@/src/lib/dashboardFetch";

export async function sessionResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || (response.status === 413 ? "Le fichier dépasse la limite de 4 Mo." : "L’action a échoué. Réessayez."));
  }
  return data;
}

export function fetchSessionResource(url, options) {
  return dashboardFetch(url, options).then(sessionResponse);
}

export function updateSessionResource(url, body) {
  return fetchSessionResource(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function downloadSessionResource(url, fileName) {
  const response = await dashboardFetch(url);
  if (!response.ok) await sessionResponse(response);
  const objectURL = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectURL;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectURL), 1000);
}
