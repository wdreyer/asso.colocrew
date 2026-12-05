// Modifications du texte d'un PDF par instruction en langage naturel (éditeur /editpdf).
// Réservé aux comptes du dashboard : l'appel est facturé sur la clé OpenAI de l'association.
import OpenAI from "openai";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { effectiveDashboardSections } from "@/src/lib/dashboardAccess";
import { adminErrorResponse, requireFirebaseUser } from "@/src/lib/serverAdminAuth";
import { adminDb } from "@/src/lib/serverFirebase";

const MAX_BLOCKS = 4000;
const MAX_CHARS = 150000;
const MAX_INSTRUCTION = 2000;

const SYSTEM = `Tu modifies le texte d'un document PDF à la demande de l'utilisateur.
Tu reçois une instruction et la liste des blocs de texte du document, au format JSON :
{"blocs":[{"i":numéro,"p":page,"t":"texte"}]}
Chaque bloc est en général une ligne du document ; "\\n" sépare les lignes d'un même bloc.

Règles :
- Ne modifie que les blocs concernés par l'instruction, et seulement la partie concernée du texte.
- Garde le reste du texte strictement identique : ponctuation, majuscules, espaces, accents.
- Garde le même nombre de lignes dans un bloc. Reste proche de la longueur d'origine quand c'est possible :
  le texte doit tenir à la même place sur la page.
- Pour vider un bloc entièrement, renvoie "t":"".
- Si l'instruction est ambiguë ou ne correspond à aucun texte, ne modifie rien et explique-le dans "message".

Réponds UNIQUEMENT avec un objet JSON :
{"modifications":[{"i":numéro,"t":"nouveau texte complet du bloc"}],"message":"résumé court en français de ce qui a été fait"}`;

// Message lisible pour les erreurs OpenAI courantes (clé, crédit, droits), avec le détail technique.
function describeAiError(error) {
  const status = error?.status;
  const code = error?.code || error?.error?.code || "";
  const type = error?.type || error?.error?.type || "";
  const detail = String(error?.message || "").slice(0, 300);
  let reason = "L'IA n'a pas pu traiter la demande.";
  if (type === "insufficient_quota" || code === "insufficient_quota" || code === "credit_balance_exhausted") reason = "Le compte OpenAI n'a plus de crédit (Billing sur platform.openai.com).";
  else if (status === 401) reason = "La clé OpenAI est refusée : vérifiez OPENAI_API_KEY sur Vercel (clé complète, sans espace).";
  else if (status === 403) reason = "La clé OpenAI n'a pas les droits nécessaires (clé restreinte ou modèle non autorisé dans le projet).";
  else if (status === 429) reason = "Trop de demandes envoyées à OpenAI : réessayez dans un instant.";
  else if (error instanceof SyntaxError) reason = "Réponse de l'IA illisible (document peut-être trop long).";
  return detail ? reason + " Détail : " + detail : reason;
}

async function requireDashboardAccount(request) {
  const user = await requireFirebaseUser(request);
  const db = adminDb();
  const [admin, account] = await Promise.all([
    db.collection(COLLECTIONS.ADMINS).doc(user.uid).get(),
    db.collection(COLLECTIONS.STAFF_ACCOUNTS).doc(user.uid).get(),
  ]);
  if (!admin.exists && !effectiveDashboardSections(account.data()).length) {
    throw Object.assign(new Error("Votre compte ne dispose pas de l'accès au dashboard."), { status: 403 });
  }
}

export async function POST(request) {
  try {
    await requireDashboardAccount(request);
  } catch (error) {
    return adminErrorResponse(error);
  }
  if (!process.env.OPENAI_API_KEY) {
    return Response.json({ error: "OPENAI_API_KEY manquante sur le serveur." }, { status: 500 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Requête invalide." }, { status: 400 });
  }
  const instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
  const blocks = Array.isArray(body?.blocks) ? body.blocks : [];
  if (!instruction) return Response.json({ error: "Écrivez une instruction." }, { status: 400 });
  if (instruction.length > MAX_INSTRUCTION) return Response.json({ error: "Instruction trop longue." }, { status: 400 });
  const clean = blocks
    .filter((block) => Number.isInteger(block?.i) && typeof block?.t === "string")
    .map((block) => ({ i: block.i, p: Number(block.p) || 1, t: block.t }));
  if (!clean.length) return Response.json({ error: "Aucun texte à modifier." }, { status: 400 });
  const totalChars = clean.reduce((sum, block) => sum + block.t.length, 0);
  if (clean.length > MAX_BLOCKS || totalChars > MAX_CHARS) {
    return Response.json({ error: "Document trop long pour l'IA : sélectionnez moins de texte." }, { status: 413 });
  }

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      max_tokens: 8000,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: "Instruction : " + instruction + "\n\n" + JSON.stringify({ blocs: clean }) },
      ],
    });
    const raw = response.choices[0]?.message?.content || "{}";
    const data = JSON.parse(raw);
    const known = new Map(clean.map((block) => [block.i, block.t]));
    const edits = (Array.isArray(data.modifications) ? data.modifications : [])
      .filter((edit) => known.has(edit?.i) && typeof edit.t === "string" && edit.t.length <= 5000 && edit.t !== known.get(edit.i))
      .map((edit) => ({ i: edit.i, t: edit.t }));
    const message = typeof data.message === "string" ? data.message.slice(0, 600) : "";
    return Response.json({ edits, message });
  } catch (error) {
    console.error("Erreur IA editpdf", error);
    return Response.json({ error: describeAiError(error) }, { status: 502 });
  }
}
