import { adminDb } from "@/src/lib/serverFirebase";
import { buildFeedbackData, isRetourForSejour, publicHomeRetour } from "@/src/lib/publicFeedback";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" };
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Avis publics, sans les questionnaires bruts (réservés à l'équipe) :
 *   ?sejour=<id>&nom=<nom du séjour>  moyennes et citations d'un séjour
 *   ?ids=a,b,c                        avis choisis pour les témoignages de la page d'accueil
 */
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  try {
    const collection = adminDb().collection("retours");

    if (params.has("ids")) {
      const ids = [...new Set(params.get("ids").split(",").map((id) => id.trim()))].filter((id) => ID.test(id)).slice(0, 50);
      if (!ids.length) return Response.json({ retours: [] }, { headers });
      const snapshots = await adminDb().getAll(...ids.map((id) => collection.doc(id)));
      const retours = snapshots.filter((entry) => entry.exists).map((entry) => publicHomeRetour(entry.id, entry.data()));
      return Response.json({ retours }, { headers });
    }

    const sejour = String(params.get("sejour") || "").slice(0, 200);
    const name = String(params.get("nom") || "").slice(0, 200);
    if (!sejour && !name) return Response.json({ error: "Séjour manquant." }, { status: 400 });
    const snapshot = await collection.get();
    const scoped = snapshot.docs
      .map((entry) => entry.data())
      .filter((item) => isRetourForSejour(item.sejourName, sejour, name));
    return Response.json(buildFeedbackData(scoped), { headers });
  } catch (error) {
    console.error("Erreur de lecture des avis", error);
    return Response.json({ error: "Avis indisponibles." }, { status: 503 });
  }
}
