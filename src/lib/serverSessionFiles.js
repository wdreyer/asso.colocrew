
import { randomUUID } from "node:crypto";
import { adminBucket } from "@/src/lib/serverFirebase";
import { SESSION_FILE_MAX } from "@/src/lib/sessionOperations";
import { privateSessionHeaders, sessionError } from "@/src/lib/serverSessionAccess";

export const isOperationId = (value) => typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);

export async function readSessionForm(request) {
  if (Number(request.headers.get("content-length")) > SESSION_FILE_MAX + 32 * 1024) {
    throw sessionError("Le fichier dépasse la limite de 4 Mo.", 413);
  }
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    throw sessionError("Le fichier est manquant.", 415);
  }
  return request.formData().catch(() => { throw sessionError("Le formulaire est illisible.", 400); });
}

function formatOf(buffer) {
  if (buffer.subarray(0, 5).toString() === "%PDF-") return ["application/pdf", "pdf"];
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return ["image/jpeg", "jpg"];
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ["image/png", "png"];
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return ["image/webp", "webp"];
  if (buffer.toString("ascii", 4, 8) === "ftyp") {
    const brand = buffer.toString("ascii", 8, 12);
    if (["heic", "heix", "hevc", "hevx"].includes(brand)) return ["image/heic", "heic"];
    if (["mif1", "msf1"].includes(brand)) return ["image/heif", "heif"];
  }
  return null;
}

export async function saveSessionFile(file, folder) {
  if (!file || typeof file.arrayBuffer !== "function" || !file.size) throw sessionError("Sélectionnez un fichier.", 400);
  if (file.size > SESSION_FILE_MAX) throw sessionError("Le fichier dépasse la limite de 4 Mo.", 413);
  const buffer = Buffer.from(await file.arrayBuffer());
  const format = formatOf(buffer);
  if (!format) throw sessionError("Déposez un PDF ou une image JPG, PNG, WebP ou HEIC.", 415);
  const [contentType, extension] = format;
  const storagePath = folder + "/" + randomUUID() + "." + extension;
  const base = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").replace(/\.[^.]+$/, "").trim().slice(0, 100);
  await adminBucket().file(storagePath).save(buffer, {
    resumable: false,
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType, cacheControl: "private, no-store" },
  });
  return { storagePath, fileName: (base || "document") + "." + extension, contentType };
}

export async function recordSessionFile(ref, file, write) {
  try {
    const used = await write();
    if (!used) await discardSessionFile(file);
  } catch (error) {
    // When the commit outcome is uncertain, check the reference before removing the object.
    const snapshot = await ref.get().catch(() => null);
    if (snapshot && snapshot.data()?.storagePath !== file.storagePath) await discardSessionFile(file);
    if (snapshot?.data()?.storagePath !== file.storagePath) throw error;
  }
}

async function discardSessionFile(file) {
  await adminBucket().file(file.storagePath).delete({ ignoreNotFound: true }).catch((error) => {
    console.error("Nettoyage d’un fichier de session", error?.code || error?.name);
  });
}

export async function downloadSessionFile(record) {
  if (!record?.storagePath) throw sessionError("Fichier introuvable.", 404);
  const [body] = await adminBucket().file(record.storagePath).download().catch((error) => {
    if (error.code === 404) throw sessionError("Fichier introuvable.", 404);
    throw error;
  });
  const encodedName = encodeURIComponent(Buffer.from(record.fileName).toString()).replace(/[!'()*]/g, (char) =>
    "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return new Response(new Uint8Array(body), {
    headers: {
      ...privateSessionHeaders,
      "Content-Type": record.contentType,
      "Content-Length": String(body.length),
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodedName,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
