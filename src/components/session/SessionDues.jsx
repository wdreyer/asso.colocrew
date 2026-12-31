"use client";

import { useState } from "react";
import { FaAngleDown, FaFileInvoiceDollar } from "react-icons/fa";
import { Badge, Card } from "@/src/components/espace/ui";
import { formatBudgetAmount } from "@/src/lib/sessionOperations";

const KINDS = {
  caf: { label: "CAF", tone: "info" },
  structure: { label: "Structure", tone: "pink" },
  other: { label: "Autre aide", tone: "neutral" },
  family: { label: "Familles", tone: "success" },
};
const money = "whitespace-nowrap tabular-nums";
const tab = "min-h-9 rounded-lg px-3 text-sm font-bold transition";

const childNames = (file) => (file.children.length ? file.children.join(", ") : "Dossier " + file.number);

/** Barre reçu / attendu. */
function Progress({ paid, expected, thin = false }) {
  const width = expected > 0 ? Math.min(100, (paid / expected) * 100) : paid > 0 ? 100 : 0;
  return (
    <div aria-hidden="true" className={"w-full overflow-hidden rounded-full bg-[#eee6f3] " + (thin ? "h-1.5" : "h-2.5")}>
      <span className="block h-full bg-[#15803d]" style={{ width: width + "%" }} />
    </div>
  );
}

function Remaining({ cents }) {
  return cents > 0
    ? <span className={"font-bold text-[#855609] " + money}>{formatBudgetAmount(cents)}</span>
    : <Badge tone="success">Soldé</Badge>;
}

function FileLabel({ file }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-sm font-bold">{childNames(file)}</span>
      <span className="block truncate text-xs text-[#6b5c7b]">
        Dossier {file.number}{file.estimated && " · montant estimé, pas encore de devis"}
      </span>
    </span>
  );
}

function ByPayer({ payers }) {
  return (
    <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
      {payers.map((payer) => {
        const kind = KINDS[payer.kind] || KINDS.other;
        const owing = payer.files.filter((file) => file.remainingCents > 0).length;
        return (
          <li key={payer.key}>
            <details className="group">
              <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-[#fbf7fb] sm:px-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_8.5rem_1.25rem] [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-bold">{payer.label}</span>
                  {payer.kind !== "family" && <Badge tone={kind.tone}>{kind.label}</Badge>}
                </span>
                <span className="text-right lg:hidden"><Remaining cents={payer.remainingCents} /></span>
                <span className="col-span-2 min-w-0 lg:col-span-1">
                  <Progress paid={payer.paidCents} expected={payer.expectedCents} />
                  <span className="mt-1 block text-xs text-[#6b5c7b]">
                    Reçu <strong className={"text-[#15803d] " + money}>{formatBudgetAmount(payer.paidCents)}</strong> sur <span className={money}>{formatBudgetAmount(payer.expectedCents)}</span>
                    {" · "}{payer.files.length} {payer.files.length > 1 ? "dossiers" : "dossier"}{owing > 0 && owing < payer.files.length && ", " + owing + " à régler"}
                  </span>
                </span>
                <span className="hidden text-right lg:block">
                  <span className="block text-xs text-[#6b5c7b]">Reste à recevoir</span>
                  <Remaining cents={payer.remainingCents} />
                </span>
                <FaAngleDown aria-hidden="true" className="hidden text-[#6b5c7b] group-open:rotate-180 lg:block" />
              </summary>
              <ul className="space-y-1 bg-[#fbf7fb] px-4 pb-3 pt-1 sm:px-5">
                {payer.files.map((file) => (
                  <li key={file.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg bg-white px-3 py-2 sm:grid-cols-[minmax(0,1fr)_9rem_8.5rem]">
                    <FileLabel file={file} />
                    <span className={"hidden text-right text-xs text-[#6b5c7b] sm:block " + money}>reçu {formatBudgetAmount(file.paidCents)} / {formatBudgetAmount(file.expectedCents)}</span>
                    <span className="text-right"><Remaining cents={file.remainingCents} /></span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function ByChild({ files }) {
  return (
    <ul className="divide-y divide-[#eee6f3] border-t border-[#eee6f3]">
      {files.map((file) => (
        <li key={file.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_8.5rem]">
          <FileLabel file={file} />
          <span className="text-right lg:order-last">
            <span className="hidden text-xs text-[#6b5c7b] lg:block">Reste à recevoir</span>
            <Remaining cents={file.remainingCents} />
          </span>
          <span className="col-span-2 flex flex-wrap gap-1.5 lg:col-span-1">
            {file.parts.map((part) => (
              <span key={part.key} className={"rounded-lg border px-2 py-1 text-xs " + (part.remainingCents > 0 ? "border-[#f6dfa4] bg-[#fff8e6] text-[#855609]" : "border-[#bbf7d0] bg-[#ecfdf3] text-[#15803d]")}>
                <strong>{part.label}</strong>{" "}
                {part.remainingCents > 0
                  ? <>doit <span className={money}>{formatBudgetAmount(part.remainingCents)}</span>{part.paidCents > 0 && <> · reçu <span className={money}>{formatBudgetAmount(part.paidCents)}</span></>}</>
                  : <>a versé <span className={money}>{formatBudgetAmount(part.paidCents)}</span></>}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Qui doit combien à l'association pour la session (bureau seulement) : par payeur ou par enfant. */
export default function SessionDues({ dues }) {
  const [view, setView] = useState("payer");
  const { payers, files, expectedCents, paidCents, remainingCents, otherCents, estimatedFiles } = dues;
  const owingPayers = payers.filter((payer) => payer.remainingCents > 0);
  return (
    <Card className="!p-0" as="section">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-bold"><FaFileInvoiceDollar aria-hidden="true" className="text-[#855609]" />Qui nous doit</h3>
          <p className="text-sm text-[#6b5c7b]">Dossiers validés seulement · les demandes en attente ne sont pas comptées.</p>
        </div>
        {files.length > 0 && (
          <div role="tablist" aria-label="Regrouper" className="flex gap-1 rounded-xl bg-[#f3eff7] p-1">
            {[["payer", "Par payeur"], ["child", "Par enfant"]].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}
                className={tab + " " + (view === key ? "bg-white text-[#24173D] shadow-sm" : "text-[#6b5c7b] hover:text-[#24173D]")}>{label}</button>
            ))}
          </div>
        )}
      </div>
      {!files.length ? <p className="border-t border-[#eee6f3] p-4 text-sm text-[#6b5c7b]">Aucun dossier validé pour l’instant.</p> : <>
        <div className="grid gap-3 border-t border-[#eee6f3] px-4 py-3 sm:grid-cols-3 sm:px-5">
          <p className="text-sm text-[#6b5c7b]">Attendu<strong className={"block text-xl text-[#24173D] " + money}>{formatBudgetAmount(expectedCents)}</strong></p>
          <p className="text-sm text-[#6b5c7b]">Déjà arrivé<strong className={"block text-xl text-[#15803d] " + money}>{formatBudgetAmount(paidCents)}</strong></p>
          <p className="text-sm text-[#6b5c7b]">Reste à recevoir<strong className={"block text-xl " + (remainingCents > 0 ? "text-[#855609] " : "text-[#15803d] ") + money}>{formatBudgetAmount(remainingCents)}</strong></p>
          <div className="sm:col-span-3"><Progress paid={paidCents} expected={expectedCents} /></div>
          {owingPayers.length > 0 && (
            <p className="text-sm sm:col-span-3">
              {owingPayers.map((payer, index) => (
                <span key={payer.key}>{index > 0 && " · "}<strong>{payer.label}</strong> <span className={"font-bold text-[#855609] " + money}>{formatBudgetAmount(payer.remainingCents)}</span></span>
              ))}
            </p>
          )}
          {(otherCents > 0 || estimatedFiles > 0) && (
            <p className="text-xs text-[#6b5c7b] sm:col-span-3">
              {otherCents > 0 && <>Plus {formatBudgetAmount(otherCents)} d’autres recettes saisies hors dossiers. </>}
              {estimatedFiles > 0 && <>{estimatedFiles} {estimatedFiles > 1 ? "dossiers n’ont" : "dossier n’a"} pas encore de devis : montant estimé.</>}
            </p>
          )}
        </div>
        {view === "payer" ? <ByPayer payers={payers} /> : <ByChild files={files} />}
      </>}
    </Card>
  );
}
