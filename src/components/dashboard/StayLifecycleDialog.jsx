"use client";

import { useState } from "react";
import Modal from "@/src/components/dashboard/ui/Modal";
import { updateSessionResource } from "@/src/lib/sessionOperationsClient";
import { isDatedStaySession, stayInOperations, stayVisibility } from "@/src/lib/stayLifecycle";
import { upcomingSessions } from "@/src/lib/availability";

export function changeStayLifecycle(body) {
  return updateSessionResource("/api/dashboard/stays/lifecycle", body);
}

export default function StayLifecycleDialog({ request, onClose, onConfirm }) {
  const { action, name, stay, dates, canRemoveProduction, linked } = request;
  const visibility = stayVisibility(stay);
  const [office, setOffice] = useState(visibility === "draft" || stayInOperations(stay));
  const [removePlan, setRemovePlan] = useState(false);
  const [archiveStay, setArchiveStay] = useState(false);
  const [state, setState] = useState({ busy: false, error: "" });
  const publish = action === "publish";
  const archive = action === "archive";
  const planOnly = action === "archivePlan";
  const operations = action === "operations";
  const enableOperations = operations && !stayInOperations(stay);
  const sessionDates = dates ?? stay?.dates;
  const hasSessionDates = Array.isArray(sessionDates) && sessionDates.some(isDatedStaySession);
  const blocked = publish && upcomingSessions(sessionDates).length === 0
    ? "Ajoutez une session à venir avec une date de début et de fin avant la mise en ligne."
    : enableOperations && !hasSessionDates
      ? "Ajoutez une session avec une date de début et de fin pour activer la préparation."
      : "";
  const operationsTitle = enableOperations ? "Activer la préparation" : "Retirer de l’espace opérationnel";
  const title = operations ? operationsTitle
    : publish ? "Mettre le séjour en ligne" : planOnly ? "Retirer le plan de Production" : "Archiver le séjour";
  const publicStatus = operations
    ? visibility === "online" ? "Le séjour reste en ligne." : "Le séjour reste hors vente."
    : archive ? "Retiré du site et fermé aux nouvelles réservations." : "Visible sur le site pour les sessions à venir.";
  const operationalStatus = archive || (operations && !enableOperations)
    ? "Retiré de la liste des séjours à préparer."
    : enableOperations || office ? "Les sessions datées rejoignent l’espace opérationnel." : "Préparation opérationnelle désactivée pour ce séjour.";

  async function submit(event) {
    event.preventDefault();
    if (blocked || state.busy) return;
    setState({ busy: true, error: "" });
    try {
      await onConfirm({ includeOperations: operations ? enableOperations : office, removeProduction: removePlan, archiveStay });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  return (
    <Modal isOpen title={title} onClose={state.busy ? undefined : onClose} closeOnBackdrop={!state.busy} closeOnEscape={!state.busy}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="font-bold text-[#24173D]">{name || "Séjour"}</p>
        <dl className="grid gap-2 rounded-xl bg-[#f7f1f8] p-3 text-sm text-[#24173D]">
          {!planOnly && <div><dt className="font-bold">Site et réservations</dt><dd>{publicStatus}</dd></div>}
          {!planOnly && <div><dt className="font-bold">Opérationnel et pédagogie</dt><dd>{operationalStatus}</dd></div>}
          {(planOnly || (!operations && linked)) && <div><dt className="font-bold">Production</dt><dd>{planOnly || removePlan ? "Retiré de la liste et du calendrier de Production." : publish ? "La fiche reste liée à son modèle de Production." : "Le plan reste dans Production."}</dd></div>}
          {planOnly && linked && <div><dt className="font-bold">Fiche séjour</dt><dd>{archiveStay ? "Archivée et retirée des listes actives." : "Conserve son état actuel sur le site et dans l’espace opérationnel."}</dd></div>}
        </dl>
        {publish && <label className="flex items-start gap-2 text-sm font-bold text-[#24173D]">
          <input type="checkbox" className="mt-1 accent-[#B8336A]" checked={office} disabled={state.busy} onChange={(event) => setOffice(event.target.checked)} />
          Activer la préparation dans Opérationnel et pédagogie
        </label>}
        {(archive || publish) && linked && canRemoveProduction && <label className="flex items-start gap-2 text-sm font-bold text-[#24173D]">
          <input type="checkbox" className="mt-1 accent-[#B8336A]" checked={removePlan} disabled={state.busy} onChange={(event) => setRemovePlan(event.target.checked)} />
          Retirer aussi le plan de Production
        </label>}
        {planOnly && linked && <label className="flex items-start gap-2 text-sm font-bold text-[#24173D]">
          <input type="checkbox" className="mt-1 accent-[#B8336A]" checked={archiveStay} disabled={state.busy} onChange={(event) => setArchiveStay(event.target.checked)} />
          Archiver aussi la fiche séjour
        </label>}
        {(archive || archiveStay) && <p className="text-sm text-[#6b5c7b]">La fiche archivée et ses dossiers restent consultables. Les réservations existantes restent accessibles aux familles.</p>}
        {(blocked || state.error) && <p role="alert" className="text-sm font-bold text-red-700">{state.error || blocked}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="dash-btn" disabled={state.busy} onClick={onClose}>Annuler</button>
          <button type="submit" className={"dash-btn " + (publish || enableOperations ? "dash-btn-primary" : "dash-btn-danger")} disabled={state.busy || Boolean(blocked)}>
            {state.busy ? "Enregistrement…" : title}
          </button>
        </div>
      </form>
    </Modal>
  );
}
