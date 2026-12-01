import { handleCafRequest } from "@/src/lib/serverReservationCaf";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Demande non valide." }, { status: 415, headers });
  }
  const body = await request.json().catch(() => null);
  try {
    const result = await handleCafRequest(body);
    if (!result) return Response.json({ error: "Ce lien n’est plus disponible. Contactez l’équipe ColoCrew si besoin." }, { status: 404, headers });
    if (result.invalid) return Response.json({ ...result, error: "Vérifiez le quotient familial et le numéro d’allocataire saisis." }, { status: 400, headers });
    return Response.json(result, { headers });
  } catch {
    return Response.json({ error: "Le formulaire est temporairement indisponible. Réessayez dans quelques instants." }, { status: 503, headers });
  }
}
