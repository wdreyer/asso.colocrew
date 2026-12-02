
"use client";

import { useState } from "react";
import Link from "next/link";
import BudgetProjection from "@/src/components/session/BudgetProjection";
import { SessionProblem, useSessionResource } from "@/src/components/session/SessionOperationsUi";
import { Loader, inputClass, labelClass } from "@/src/components/espace/ui";
import { useSessionCatalog } from "@/src/lib/sessions";
import { sessionBudgetHref } from "@/src/lib/sessionOperations";

function SessionForecast({ session }) {
  const url = "/api/sessions/" + encodeURIComponent(session.id) + "/budget?espace=bureau&vue=projection";
  const { data, error, refresh } = useSessionResource(url, 60000);
  return (
    <div className="space-y-3">
      <SessionProblem error={error} retry={refresh} />
      {data && <BudgetProjection projection={data} />}
      {!data && !error && <Loader label="Calcul du prévisionnel…" />}
    </div>
  );
}

export default function StayBudgetOverview({ sejourId }) {
  const { sessions, loading } = useSessionCatalog();
  const [selected, setSelected] = useState("");
  const dates = sessions.filter((session) => session.sejourId === sejourId);
  const session = dates.find((item) => item.id === selected) || dates[0];
  if (loading || !session) return null;
  return (
    <section aria-label="Budget prévisionnel par session" className="mb-5 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block min-w-0">
          <span className={labelClass}>Session du prévisionnel</span>
          <select className={inputClass} value={session.id} onChange={(event) => setSelected(event.target.value)}>
            {dates.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <Link className="dash-btn dash-btn-primary" href={sessionBudgetHref(session.id, { edit: true })}>Répartir le budget de la session</Link>
      </div>
      <SessionForecast key={session.id} session={session} />
    </section>
  );
}
