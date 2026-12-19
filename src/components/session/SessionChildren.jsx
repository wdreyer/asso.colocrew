"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Card, EmptyState, inputClass, Loader } from "@/src/components/espace/ui";
import { CHILD_DOCUMENT_TYPES } from "@/src/lib/sessionOperations";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { DocumentStatus, PrivateDownload, ReviewActions, SessionProblem, shortDate, useSessionResource } from "./SessionOperationsUi";

/**
 * Enfants d'une session (siège comme direction) : la liste avec l'essentiel, et pour chaque enfant une
 * fiche détaillée avec ses pièces. Aucune information financière n'est envoyée par l'API.
 */

function ageAt(birthDate, onDate) {
  const birth = /^\d{4}-\d{2}-\d{2}$/.test(birthDate || "") ? birthDate : "";
  if (!birth) return null;
  const day = /^\d{4}-\d{2}-\d{2}/.test(onDate || "") ? onDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const [by, bm, bd] = birth.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return age >= 0 && age < 30 ? age : null;
}

function frenchDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value || "";
}

function travel(child) {
  if (!child.departureCity && !child.returnCity) return "";
  if (!child.returnCity || child.returnCity === child.departureCity) return child.departureCity;
  return (child.departureCity || "—") + " → " + child.returnCity;
}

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

function Field({ label, children }) {
  if (!children) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold uppercase tracking-wide text-[#9a8cab]">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-[#24173D]">{children}</dd>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="border-t border-[#ece3f3] px-5 py-4 sm:px-6">
      <h3 className="mb-3 text-sm font-extrabold text-[#B8336A]">{title}</h3>
      {children}
    </section>
  );
}

function ChildDialog({ child, url, canReview, refresh, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const { guardian } = child;
  const others = child.siblings.filter((name) => name !== child.name);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="child-dialog-title"
      onClick={(event) => { if (event.target === ref.current) ref.current.close(); }}
      className="m-auto max-h-[90vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-3xl bg-white p-0 text-[#24173D] shadow-2xl backdrop:bg-[#24173D]/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-white px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id="child-dialog-title" className="text-xl font-bold">{child.name}</h2>
          <p className="text-sm text-[#6b5c7b]">
            {[child.age != null && child.age + " ans", child.birthDate && "né·e le " + frenchDate(child.birthDate), child.reference && "réservation " + child.reference].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={() => ref.current.close()} className="rounded-full px-3 py-1 text-2xl leading-none text-[#6b5c7b] hover:bg-[#f8f2fb]" aria-label="Fermer">×</button>
      </header>

      <Section title="Enfant">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Field label="Date de naissance">{frenchDate(child.birthDate)}</Field>
          <Field label="Lieu de naissance">{child.birthPlace}</Field>
          <Field label="Adresse">{child.address}</Field>
          <Field label="Inscrit·e avec">{others.join(", ")}</Field>
        </dl>
        {!child.birthDate && !child.birthPlace && !child.address && <p className="text-sm text-[#6b5c7b]">Pas d’autre information sur l’enfant dans la réservation.</p>}
      </Section>

      <Section title="Responsable légal">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom">{[guardian.name, guardian.relation && "(" + guardian.relation + ")"].filter(Boolean).join(" ")}</Field>
          <Field label="Téléphone">{guardian.phone && <a href={"tel:" + guardian.phone.replace(/[^\d+]/g, "")} className="font-bold text-[#B8336A]">{guardian.phone}</a>}</Field>
          <Field label="E-mail">{guardian.email && <a href={"mailto:" + guardian.email} className="font-bold text-[#B8336A]">{guardian.email}</a>}</Field>
          <Field label="Adresse du responsable">{guardian.address}</Field>
        </dl>
        {!guardian.name && !guardian.phone && !guardian.email && <p className="text-sm text-[#6b5c7b]">Non renseigné dans la réservation.</p>}
      </Section>

      {(child.departureCity || child.returnCity) && (
        <Section title="Transport">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label="Aller depuis">{child.departureCity}</Field>
            <Field label="Retour vers">{child.returnCity}</Field>
          </dl>
        </Section>
      )}

      {child.message && (
        <Section title="Message de la famille à l’inscription">
          <p className="whitespace-pre-line text-sm leading-relaxed text-[#5b4d6b]">{child.message}</p>
        </Section>
      )}

      <Section title={"Pièces · " + child.pieces.length}>
        {child.pieces.length ? (
          <ul>{child.pieces.map((item) => <PieceRow key={item.id} item={item} dossier={child.dossierId} url={url} canReview={canReview} refresh={refresh} />)}</ul>
        ) : <p className="text-sm text-[#6b5c7b]">Aucune pièce déposée pour l’instant.</p>}
        {child.orphans.length > 0 && (
          <details className="mt-3 rounded-xl bg-[#fbf6fb] px-3">
            <summary className="cursor-pointer py-2.5 text-sm font-bold">Pièces du dossier liées à une ancienne fiche enfant · {child.orphans.length}</summary>
            <ul>{child.orphans.map((item) => <PieceRow key={item.id} item={item} dossier={child.dossierId} url={url} canReview={canReview} refresh={refresh} />)}</ul>
          </details>
        )}
      </Section>
    </dialog>
  );
}

export default function SessionChildren({ url, startDate = "" }) {
  const { data, error, refresh } = useSessionResource(url);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");

  const children = useMemo(() => (data?.dossiers || []).flatMap((dossier) => {
    const orphans = dossier.documents.filter((item) => item.needsAssignment);
    return dossier.children.map((child) => {
      const pieces = dossier.documents.filter((item) => item.childKey === child.key);
      return {
        ...child, id: dossier.id + "/" + child.key, dossierId: dossier.id, reference: dossier.reference,
        guardian: dossier.guardian || {}, departureCity: dossier.departureCity, returnCity: dossier.returnCity, message: dossier.message,
        siblings: dossier.children.map((item) => item.name), age: ageAt(child.birthDate, startDate),
        pieces, orphans, toCheck: pieces.filter((item) => item.status === "received").length,
        toReplace: pieces.filter((item) => item.status === "rejected").length,
      };
    });
  }).sort((a, b) => (a.lastName || a.name).localeCompare(b.lastName || b.name, "fr") || a.name.localeCompare(b.name, "fr")), [data, startDate]);

  if (!data) return error ? <SessionProblem error={error} retry={refresh} /> : <Loader label="Chargement des enfants…" />;
  const needle = search.toLocaleLowerCase("fr").trim();
  const shown = children.filter((child) => !needle || [child.name, child.reference, child.guardian.name, child.departureCity, child.returnCity]
    .some((value) => String(value || "").toLocaleLowerCase("fr").includes(needle)));
  const toCheck = children.reduce((sum, child) => sum + child.toCheck, 0);
  const open = children.find((child) => child.id === selected);

  return (
    <div className="space-y-4">
      <SessionProblem error={error} retry={refresh} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#6b5c7b]"><strong className="text-[#24173D]">{children.length}</strong> {children.length > 1 ? "enfants inscrits (dossiers validés)" : "enfant inscrit (dossier validé)"}</p>
        {toCheck > 0 && <Badge tone="info">{toCheck} {toCheck === 1 ? "pièce à vérifier" : "pièces à vérifier"}</Badge>}
      </div>
      {children.length > 0 && (
        <label className="block sm:max-w-sm">
          <span className="sr-only">Rechercher un enfant, un responsable, une ville</span>
          <input type="search" placeholder="Rechercher un enfant, un responsable, une ville…" value={search} onChange={(event) => setSearch(event.target.value)} className={inputClass} />
        </label>
      )}
      {!shown.length ? <EmptyState title={needle ? "Aucun enfant trouvé" : "Aucune réservation validée pour cette session"} /> : (
        <Card className="!p-0 overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_4rem_minmax(0,1fr)_minmax(0,1.3fr)_8rem] gap-3 bg-[#f8f4fa] px-4 py-2 text-xs font-bold text-[#6b5c7b] md:grid">
            <span>Enfant</span><span>Âge</span><span>Transport</span><span>Responsable</span><span className="text-right">Pièces</span>
          </div>
          <ul className="divide-y divide-[#eee6f3]">
            {shown.map((child) => (
              <li key={child.id}>
                <button type="button" onClick={() => setSelected(child.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 text-left transition hover:bg-[#fbf6fb] focus-visible:bg-[#fbf6fb] md:grid-cols-[minmax(0,1.4fr)_4rem_minmax(0,1fr)_minmax(0,1.3fr)_8rem]">
                  <span className="min-w-0 truncate font-bold text-[#24173D]">{child.name}</span>
                  <span className="text-sm text-[#514361]">{child.age != null ? child.age + " ans" : "—"}</span>
                  <span className="col-span-2 min-w-0 truncate text-sm text-[#514361] md:col-span-1">{travel(child) || <span className="text-[#9a8cab]">—</span>}</span>
                  <span className="col-span-2 min-w-0 truncate text-sm text-[#514361] md:col-span-1">{[child.guardian.name, child.guardian.phone].filter(Boolean).join(" · ") || "—"}</span>
                  <span className="col-span-2 flex flex-wrap items-center gap-1.5 md:col-span-1 md:justify-end">
                    <span className="text-sm text-[#514361]">{child.pieces.length} {child.pieces.length > 1 ? "pièces" : "pièce"}</span>
                    {child.toCheck > 0 && <Badge tone="info">{child.toCheck} à vérifier</Badge>}
                    {child.toReplace > 0 && <Badge tone="danger">{child.toReplace} à remplacer</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {open && <ChildDialog key={open.id} child={open} url={url} canReview={data.canReview} refresh={refresh} onClose={() => setSelected("")} />}
    </div>
  );
}
