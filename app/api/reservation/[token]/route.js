import { adminDb } from "@/src/lib/serverFirebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { familyCafFields, isReservationAccessToken, submitFamilyCaf } from "@/src/lib/serverReservationCaf";

const headers = { "Cache-Control": "private, no-store" };
const notFound = () => Response.json({ error: "Réservation introuvable." }, { status: 404, headers });

export async function GET(_request, { params }) {
  const { token } = await params;
  if (!isReservationAccessToken(token)) return notFound();
  try {
    const snapshot = await adminDb().collection(COLLECTIONS.RESERVATIONS)
      .where("tokenUnique", "==", token).limit(1).get();
    if (snapshot.empty) return notFound();
    const booking = snapshot.docs[0].data();
    const { numeroDeReservation, createdAt, status, payment, options, minor, legal, documents, sejour, transport } = booking;
    return Response.json({
      numeroDeReservation,
      createdAt: createdAt?.toDate?.().toISOString() || createdAt,
      status, payment, options, minor, legal, documents, sejour, transport,
      cafFields: familyCafFields(booking),
    }, { headers });
  } catch (error) {
    console.error("Erreur de lecture d’une réservation", error);
    return Response.json({ error: "La réservation est temporairement indisponible." }, { status: 503, headers });
  }
}

export async function POST(request, { params }) {
  const { token } = await params;
  if (!isReservationAccessToken(token)) return notFound();
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Demande non valide." }, { status: 415, headers });
  }
  const body = await request.json().catch(() => null);
  if (!body || body.action !== "complete-caf") {
    return Response.json({ error: "Demande non valide." }, { status: 400, headers });
  }
  try {
    const result = await submitFamilyCaf(token, body);
    if (!result) return notFound();
    if (result.invalid) {
      return Response.json({ ...result, error: "Vérifiez les informations CAF saisies." }, { status: 400, headers });
    }
    return Response.json(result, { headers });
  } catch {
    return Response.json({ error: "Le formulaire est temporairement indisponible. Réessayez dans quelques instants." }, { status: 503, headers });
  }
}
