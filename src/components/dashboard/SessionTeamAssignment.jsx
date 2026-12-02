"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { FaPlus } from "react-icons/fa";
import { Card, Loader, buttonPrimary, buttonSecondary, inputClass, labelClass } from "@/src/components/espace/ui";
import { SessionProblem, useSessionResource } from "@/src/components/session/SessionOperationsUi";
import { sessionBudgetHref } from "@/src/lib/dashboardSessions";
import { fetchSessionResource } from "@/src/lib/sessionOperationsClient";

function searchText(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function AssignmentPicker({ sessionId, team, onAssigned, canManageBudget }) {
  const url = "/api/dashboard/sessions/" + encodeURIComponent(sessionId) + "/assignments";
  const { data, error, refresh } = useSessionResource(url);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState(null);
  const [added, setAdded] = useState([]);
  const searchId = useId();
  const postId = useId();
  const assignedIds = new Set([...team.map((person) => person.id), ...added]);
  const filter = searchText(query);
  const groups = (data?.groups || []).map((group) => ({
    ...group,
    people: group.people.filter((person) => !assignedIds.has(person.id)
      && searchText(person.name + " " + group.label).includes(filter)),
  })).filter((group) => group.people.length);

  function choose(person) {
    setProblem("");
    setSelected(selected?.id === person.id ? null : person);
  }

  async function assign(event) {
    event.preventDefault();
    if (busy || !selected?.roleKey) return;
    setBusy(true);
    setProblem("");
    try {
      const assignment = await fetchSessionResource(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: selected.id, roleKey: selected.roleKey }),
      });
      setAdded((previous) => [...previous, selected.id]);
      setResult(assignment);
      setSelected(null);
      onAssigned();
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {result && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#eff8f2] px-3 py-2 text-sm text-green-900">
          <p role="status">{result.name} fait maintenant partie de l’équipe.</p>
          {canManageBudget && result.direction && (
            <Link className="font-bold underline" href={sessionBudgetHref(sessionId, { assignmentId: result.id })}>Répartir le budget</Link>
          )}
        </div>
      )}
      <SessionProblem error={error} retry={refresh} />
      {!data && !error && <Loader label="Chargement de l’équipe…" />}
      {data && (
        <>
          <div className="max-w-md">
            <label htmlFor={searchId} className={labelClass}>Rechercher une personne ou un poste</label>
            <input id={searchId} type="search" value={query} onChange={(event) => {
              setQuery(event.target.value);
              setSelected(null);
              setProblem("");
            }} className={inputClass} disabled={busy} />
          </div>
          {groups.length > 0 ? (
            <div className="max-h-[min(34rem,65vh)] space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-[#eee6f3] p-2 sm:p-3">
              {groups.map((group) => (
                <div key={group.id}>
                  <h3 className="rounded-lg bg-[#f7f1f8] px-3 py-2 text-sm font-bold text-[#5b3669]">{group.label}</h3>
                  <ul className="divide-y divide-[#eee6f3]">
                    {group.people.map((person) => (
                      <li key={person.id}>
                        <button type="button" aria-expanded={selected?.id === person.id} onClick={() => choose(person)} disabled={busy}
                          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm font-semibold text-[#24173D] hover:bg-[#fcf8fc]">
                          <span>{person.name}</span>
                          <FaPlus aria-hidden="true" className="size-3 shrink-0 text-[#9c2a59]" />
                        </button>
                        {selected?.id === person.id && (
                          <form onSubmit={assign} className="space-y-2 px-3 pb-3">
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="w-full sm:w-64">
                                <label htmlFor={postId} className={labelClass}>Poste</label>
                                <select id={postId} className={inputClass} value={selected.roleKey} onChange={(event) => {
                                  setSelected({ ...selected, roleKey: event.target.value });
                                  setProblem("");
                                }} required disabled={busy}>
                                  <option value="">Choisir un poste</option>
                                  {data.roles.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}
                                </select>
                              </div>
                              <button type="submit" className={buttonPrimary} disabled={busy || !selected.roleKey}>
                                {busy ? "Affectation…" : "Affecter à cette session"}
                              </button>
                            </div>
                            <SessionProblem error={problem} />
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-[#6b5c7b]">{filter ? "Aucun résultat." : "Aucune autre personne à affecter."}</p>}
        </>
      )}
    </div>
  );
}

export default function SessionTeamAssignment({ sessionId, team, onAssigned, canManageBudget }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <Card>
      <button type="button" aria-expanded={open} aria-controls={panelId} className={buttonSecondary} onClick={() => setOpen(!open)}>
        {!open && <FaPlus aria-hidden="true" className="size-3" />}
        {open ? "Fermer la liste" : "Affecter une personne"}
      </button>
      <div id={panelId} hidden={!open} className="mt-4">
        {open && <AssignmentPicker sessionId={sessionId} team={team} onAssigned={onAssigned} canManageBudget={canManageBudget} />}
      </div>
    </Card>
  );
}
