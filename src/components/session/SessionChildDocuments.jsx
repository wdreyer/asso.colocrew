
"use client";

import { useState } from "react";
import { Badge, Card, EmptyState, inputClass, labelClass, Loader } from "@/src/components/espace/ui";
import { CHILD_DOCUMENT_TYPES } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { DocumentStatus, PrivateDownload, ReviewActions, SessionProblem, shortDate, useSessionResource } from "./SessionOperationsUi";

function PieceRow({ item, url, dossier, canReview, refresh }) {
  const type = CHILD_DOCUMENT_TYPES.find((entry) => entry.key === item.type);
  return (
    <li className="space-y-2 border-t border-[#ece3f3] py-3 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold text-[#24173D]">{type?.label || "Document"}{item.needsAssignment && " · " + item.childName}</p>
          <p className="break-all text-sm text-[#6b5c7b]">{item.fileName}{item.createdAt && " · " + shortDate(item.createdAt)}</p>
        </div>
        <DocumentStatus status={item.status} />
      </div>
      {item.reviewNote && <p className="text-sm text-red-700">{item.reviewNote}</p>}
      <div className="flex flex-wrap items-start gap-2">
        <PrivateDownload url={url + "&dossier=" + encodeURIComponent(dossier) + "&fichier=" + item.id} fileName={item.fileName}>Télécharger</PrivateDownload>
        {canReview && item.status === "received" && (
          <ReviewActions id={"piece-" + item.id} acceptLabel="Marquer vérifiée" rejectLabel="Demander un remplacement" canAccept={!item.needsAssignment} onReview={async (accepted, note) => {
            await updateSessionResource(url, { dossier, id: item.id, status: accepted ? "accepted" : "rejected", note });
            refresh();
          }} />
        )}
      </div>
    </li>
  );
}

export default function SessionChildDocuments({ url }) {
  const { data, error, refresh } = useSessionResource(url);
  const [search, setSearch] = useState("");
  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement des pièces…" />;
  const needle = search.toLocaleLowerCase("fr").trim();
  const dossiers = data.dossiers.filter((dossier) => !needle || [dossier.reference, ...dossier.children.map((child) => child.name)]
    .some((value) => value.toLocaleLowerCase("fr").includes(needle)));
  const count = data.dossiers.reduce((sum, dossier) => sum + dossier.documents.filter((item) => item.status === "received").length, 0);
  return (
    <div className="space-y-4">
      <SessionProblem error={error} retry={refresh} />
      {data.dossiers.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="block grow sm:max-w-sm">
            <span className={labelClass}>Rechercher un enfant ou une réservation</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} className={inputClass} />
          </label>
          {count > 0 && <Badge tone="info">{count} {count === 1 ? "pièce à vérifier" : "pièces à vérifier"}</Badge>}
        </div>
      )}
      {!dossiers.length && <EmptyState title={needle ? "Aucun dossier trouvé" : "Aucune réservation validée pour cette session"} />}
      {dossiers.map((dossier) => (
        <Card key={dossier.id}>
          {dossier.reference && <p className="mb-2 text-xs font-semibold text-[#6b5c7b]">{dossier.reference}</p>}
          {dossier.children.map((child) => {
            const pieces = dossier.documents.filter((item) => item.childKey === child.key);
            return (
              <details key={child.key} className="border-t border-[#ece3f3] first:border-t-0">
                <summary className="cursor-pointer py-3 font-bold text-[#24173D]">
                  {child.name} <span className="ml-1 text-sm font-medium text-[#6b5c7b]">{pieces.length ? "· " + pieces.length + (pieces.length === 1 ? " pièce" : " pièces") : "· aucune pièce"}</span>
                </summary>
                {pieces.length > 0 && <ul>{pieces.map((item) => <PieceRow key={item.id} item={item} dossier={dossier.id} url={url} canReview={data.canReview} refresh={refresh} />)}</ul>}
              </details>
            );
          })}
          {dossier.documents.some((item) => item.needsAssignment) && (
            <details className="border-t border-[#ece3f3]">
              <summary className="cursor-pointer py-3 font-bold text-[#24173D]">Pièces liées à une ancienne fiche enfant</summary>
              <ul>{dossier.documents.filter((item) => item.needsAssignment).map((item) => (
                <PieceRow key={item.id} item={item} dossier={dossier.id} url={url} canReview={data.canReview} refresh={refresh} />
              ))}</ul>
            </details>
          )}
        </Card>
      ))}
    </div>
  );
}
