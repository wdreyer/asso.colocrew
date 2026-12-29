"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { buttonPrimary, buttonSecondary, inputClass } from "@/src/components/espace/ui";
import { sessionResponse } from "@/src/lib/sessionOperationsClient";
import {
  buildRegistrationDossierParts, buildRegistrationDossierPdf, DOSSIER_DISEASES, DOSSIER_EXPECTATIONS, DOSSIER_VACCINES,
  dossierAnswersFromReservation, emptyDossierAnswers, fullName, loadRegistrationDossierTemplate, REGISTRATION_DOSSIER_TEMPLATE,
  registrationDossierFileName, reservationChildren, saveBytes,
} from "@/src/lib/registrationDossierPdf";
import FamilyDocumentVerification from "./FamilyDocumentVerification";
import SignaturePad from "./SignaturePad";

const field = inputClass + " !py-2.5";
const caption = "mb-1 block text-sm font-bold text-[#24173D]";
const STEPS = ["Enfant et responsables", "Santé", "Charte", "Signatures"];
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

function Text({ label, value, onChange, type = "text", placeholder = "", className = "", autoComplete = "off", inputMode }) {
  return (
    <label className={"block min-w-0 " + className}>
      <span className={caption}>{label}</span>
      <input type={type} value={value || ""} onChange={(event) => onChange(event.target.value)} placeholder={placeholder}
        autoComplete={autoComplete} inputMode={inputMode} maxLength={200} className={field} />
    </label>
  );
}

function Area({ label, value, onChange, placeholder = "", rows = 3, className = "" }) {
  return (
    <label className={"block min-w-0 " + className}>
      <span className={caption}>{label}</span>
      <textarea rows={rows} value={value || ""} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={600} className={field} />
    </label>
  );
}

/** Choix exclusif sous forme de boutons ; un second clic sur la réponse choisie l'efface. */
function Choice({ label, value, onChange, options = [["oui", "Oui"], ["non", "Non"]], className = "" }) {
  return (
    <fieldset className={"min-w-0 " + className}>
      <legend className={caption}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([key, text]) => (
          <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(value === key ? "" : key)}
            className={"min-h-10 rounded-xl border px-4 text-sm font-bold transition " + (value === key
              ? "border-[#B8336A] bg-[#B8336A] text-white" : "border-[#e2d8ec] bg-white text-[#24173D] hover:border-[#B8336A]")}>
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Section({ title, hint, children }) {
  return (
    <section className="border-t border-[#ece3f3] pt-5 first:border-t-0 first:pt-0">
      <h4 className="text-base font-bold text-[#24173D]">{title}</h4>
      {hint && <p className="mt-0.5 text-sm text-[#6b5c7b]">{hint}</p>}
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

const grid = "grid gap-4 sm:grid-cols-2";

/** Photo réduite (600 px de haut au plus) pour rester légère dans le PDF. */
async function photoDataUrl(file) {
  const url = URL.createObjectURL(file);
  try {
    const picture = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Cette image ne peut pas être lue. Choisissez une photo JPG ou PNG."));
      element.src = url;
    });
    const scale = Math.min(1, 600 / picture.naturalHeight, 450 / picture.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.naturalWidth * scale);
    canvas.height = Math.round(picture.naturalHeight * scale);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Ce qui manque pour envoyer le dossier, avec l'étape où le compléter. */
function missingItems(answers) {
  const { legal1, health, signatures } = answers;
  const items = [];
  const need = (condition, label, step) => { if (!condition) items.push({ label, step }); };
  need(answers.child.sex, "le sexe de l’enfant", 0);
  need(legal1.lastName && legal1.firstName, "le nom du responsable 1", 0);
  need(legal1.phone, "le téléphone du responsable 1", 0);
  need(answers.imageRights, "votre choix sur le droit à l’image", 0);
  need(health.contact1.name && health.contact1.phone, "un contact en cas d’urgence (nom et téléphone)", 1);
  need(health.treatment, "si l’enfant suit un traitement", 1);
  need(health.allergies.food && health.allergies.drugs && health.allergies.asthma, "les allergies (alimentaires, médicamenteuses, asthme)", 1);
  need(health.enuresis && health.diet && health.pai, "l’énurésie, le régime alimentaire et le PAI", 1);
  need(answers.signedOn, "la date", 3);
  need(signatures.legal1, "la signature du responsable légal", 3);
  need(signatures.minor, "la signature de l’enfant", 3);
  return items;
}

function draftKey(token, childIndex) {
  return "colocrew-dossier:" + token + ":" + childIndex;
}

function initialAnswers(reservation, childIndex, token) {
  const fromReservation = dossierAnswersFromReservation(reservation, childIndex);
  let draft = null;
  try {
    draft = typeof window === "undefined" ? null : JSON.parse(window.localStorage.getItem(draftKey(token, childIndex)) || "null");
  } catch {
    draft = null;
  }
  const base = emptyDossierAnswers();
  const answers = draft ? {
    ...base, ...draft,
    health: { ...base.health, ...draft.health, allergies: { ...base.health.allergies, ...draft.health?.allergies } },
    signatures: { ...base.signatures, ...draft.signatures },
  } : fromReservation;
  // L'enfant et le séjour viennent toujours de la réservation.
  return { ...answers, child: { ...fromReservation.child, sex: answers.child?.sex || "" }, stay: fromReservation.stay, signedOn: answers.signedOn || today() };
}

export default function RegistrationDossierForm({ reservation, token, childIndex, onClose, onSent }) {
  const url = "/api/reservation/" + encodeURIComponent(token) + "/documents";
  const [answers, setAnswers] = useState(() => initialAnswers(reservation, childIndex, token));
  const [step, setStep] = useState(0);
  const [state, setState] = useState({ busy: "", error: "", notice: "", verify: null, missing: [] });
  const operations = useRef(null);
  const top = useRef(null);
  const childName = fullName(answers.child) || "votre enfant";

  // Brouillon gardé sur cet appareil jusqu'à l'envoi.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(draftKey(token, childIndex), JSON.stringify(answers));
      } catch {
        // Stockage plein ou refusé : le formulaire reste utilisable, sans brouillon.
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [answers, token, childIndex]);

  const update = (change) => {
    operations.current = null;
    setAnswers((previous) => {
      const next = structuredClone(previous);
      change(next);
      return next;
    });
  };
  const bind = (read, write) => ({ value: read(answers), onChange: (value) => update((next) => write(next, value)) });

  const goTo = (index) => {
    setStep(index);
    setState((previous) => ({ ...previous, error: "", notice: "" }));
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const download = async () => {
    setState((previous) => ({ ...previous, busy: "download", error: "", notice: "" }));
    try {
      saveBytes(await buildRegistrationDossierPdf(await loadRegistrationDossierTemplate(), answers), registrationDossierFileName(answers));
      setState((previous) => ({ ...previous, busy: "" }));
    } catch {
      setState((previous) => ({ ...previous, busy: "", error: "Le PDF n’a pas pu être créé. Réessayez dans un instant." }));
    }
  };

  const send = async () => {
    const missing = missingItems(answers);
    if (missing.length) {
      setState((previous) => ({ ...previous, missing, error: "", notice: "" }));
      return;
    }
    setState((previous) => ({ ...previous, busy: "send", error: "", notice: "", missing: [] }));
    try {
      const info = await sessionResponse(await fetch(url));
      if (!info.available) throw new Error("Ce dossier ne permet plus de déposer de pièces.");
      if (info.needsVerification) {
        setState((previous) => ({ ...previous, busy: "", verify: { canVerify: info.canVerify } }));
        return;
      }
      // Même rang que dans la réservation ; à défaut, même nom.
      const child = reservationChildren(reservation)[childIndex] || {};
      const name = [child.firstName || child.prenom, child.lastName || child.nom].filter(Boolean).join(" ").trim();
      const target = info.children[childIndex]?.name === name ? info.children[childIndex] : info.children.find((item) => item.name === name) || info.children[childIndex];
      if (!target) throw new Error("Cet enfant n’est plus dans la réservation. Actualisez la page.");
      const parts = await buildRegistrationDossierParts(await loadRegistrationDossierTemplate(), answers);
      // Les mêmes identifiants à chaque nouvel essai : une pièce déjà reçue n'est pas déposée deux fois.
      operations.current ||= parts.map(() => crypto.randomUUID());
      for (const [index, part] of parts.entries()) {
        const body = new FormData();
        body.set("id", operations.current[index]);
        body.set("type", part.type);
        body.set("childKey", target.key);
        body.set("file", new File([part.bytes], part.fileName, { type: "application/pdf" }));
        await sessionResponse(await fetch(url, { method: "POST", body }));
      }
      operations.current = null;
      try { window.localStorage.removeItem(draftKey(token, childIndex)); } catch { /* rien à effacer */ }
      setState((previous) => ({ ...previous, busy: "", verify: null, notice: "Le dossier de " + childName + " a bien été envoyé : fiche d’inscription, fiche sanitaire et charte." }));
      onSent?.();
    } catch (failure) {
      setState((previous) => ({ ...previous, busy: "", error: failure.message || "L’envoi a échoué. Réessayez." }));
    }
  };

  const vaccineFields = useMemo(() => [...DOSSIER_VACCINES.required.map((item) => ({ ...item, required: true })), ...DOSSIER_VACCINES.recommended], []);
  const sent = Boolean(state.notice);

  return (
    <div ref={top} className="mt-4 scroll-mt-24 rounded-2xl border border-[#ece3f3] bg-[#fdfbfe] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-[#24173D]">Dossier de {childName}</h3>
          <p className="text-sm text-[#6b5c7b]">{answers.stay.name}{answers.stay.dates ? " · " + answers.stay.dates : ""}</p>
        </div>
        <button type="button" onClick={onClose} className="text-sm font-bold text-[#9c2a59] underline">Fermer</button>
      </div>

      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Étapes">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button type="button" onClick={() => goTo(index)} aria-current={step === index ? "step" : undefined}
              className={"w-full rounded-xl border px-3 py-2 text-left text-sm font-bold transition " + (step === index
                ? "border-[#B8336A] bg-[#fbeef4] text-[#9c2a59]" : "border-[#ece3f3] bg-white text-[#584369] hover:border-[#B8336A]")}>
              <span className="block text-xs font-semibold opacity-70">Étape {index + 1}</span>{label}
            </button>
          </li>
        ))}
      </ol>

      <div className="mt-5 space-y-5">
        {step === 0 && (
          <>
            <Section title="L’enfant" hint="Nom, date de naissance et séjour viennent de votre réservation.">
              <p className="text-sm text-[#24173D]"><strong>{childName}</strong>{answers.child.birthDate ? ", né·e le " + answers.child.birthDate : ""}</p>
              <Choice label="Sexe" options={[["F", "Fille"], ["M", "Garçon"]]} {...bind((a) => a.child.sex, (a, v) => { a.child.sex = v; })} />
            </Section>
            {[["legal1", "Responsable 1"], ["legal2", "Responsable 2 (facultatif)"]].map(([key, title]) => (
              <Section key={key} title={title}>
                <div className={grid}>
                  <Text label="Nom" autoComplete={key === "legal1" ? "family-name" : "off"} {...bind((a) => a[key].lastName, (a, v) => { a[key].lastName = v; })} />
                  <Text label="Prénom" autoComplete={key === "legal1" ? "given-name" : "off"} {...bind((a) => a[key].firstName, (a, v) => { a[key].firstName = v; })} />
                  <Text label="Lien avec l’enfant" placeholder="Mère, père, tuteur…" {...bind((a) => a[key].relation, (a, v) => { a[key].relation = v; })} />
                  <Text label="Téléphone" type="tel" inputMode="tel" {...bind((a) => a[key].phone, (a, v) => { a[key].phone = v; })} />
                  <Text label="Mail" type="email" {...bind((a) => a[key].email, (a, v) => { a[key].email = v; })} />
                  <Text label="N° allocataire CAF" {...bind((a) => a[key].caf, (a, v) => { a[key].caf = v; })} />
                  <Text label="Adresse" className="sm:col-span-2" {...bind((a) => a[key].address, (a, v) => { a[key].address = v; })} />
                </div>
              </Section>
            ))}
            <Section title="Inscription via une structure" hint="Seulement si l’enfant est inscrit·e par une structure partenaire.">
              <details open={Object.values(answers.structure).some(Boolean)} className="group">
                <summary className="cursor-pointer text-sm font-bold text-[#9c2a59]">Renseigner la structure</summary>
                <div className={grid + " mt-3"}>
                  <Text label="Nom de la structure" {...bind((a) => a.structure.name, (a, v) => { a.structure.name = v; })} />
                  <Text label="Responsable de la structure" {...bind((a) => a.structure.manager, (a, v) => { a.structure.manager = v; })} />
                  <Text label="Adresse" className="sm:col-span-2" {...bind((a) => a.structure.address, (a, v) => { a.structure.address = v; })} />
                  <Text label="Numéro(s)" type="tel" {...bind((a) => a.structure.phones, (a, v) => { a.structure.phones = v; })} />
                  <Text label="Mail" type="email" {...bind((a) => a.structure.email, (a, v) => { a.structure.email = v; })} />
                </div>
              </details>
            </Section>
            <Section title="Personnes autorisées à récupérer l’enfant" hint="Au retour, l’enfant est remis à un responsable légal ou à une personne majeure indiquée ici, sur présentation d’une pièce d’identité.">
              {answers.pickup.map((_, row) => (
                <div key={row} className="grid gap-3 sm:grid-cols-3">
                  <Text label={"Personne " + (row + 1) + " : nom et prénom"} {...bind((a) => a.pickup[row].name, (a, v) => { a.pickup[row].name = v; })} />
                  <Text label="Lien avec l’enfant" {...bind((a) => a.pickup[row].relation, (a, v) => { a.pickup[row].relation = v; })} />
                  <Text label="Téléphone" type="tel" inputMode="tel" {...bind((a) => a.pickup[row].phone, (a, v) => { a.pickup[row].phone = v; })} />
                </div>
              ))}
              <label className="flex items-start gap-3 text-sm text-[#24173D]">
                <input type="checkbox" checked={answers.leaveAlone} onChange={(event) => update((a) => { a.leaveAlone = event.target.checked; })} className="mt-0.5 size-5 accent-[#B8336A]" />
                J’autorise mon enfant à repartir seul·e à l’arrivée du groupe, au retour du séjour.
              </label>
            </Section>
            <Section title="Droit à l’image" hint="Des photos et vidéos pourront être prises pendant le séjour, notamment pour le projet artistique et la communication de ColoCrew. Elles ne sont jamais cédées ni vendues, peuvent être utilisées 5 ans et l’accord peut être retiré à tout moment.">
              <Choice label="Votre choix" options={[["accept", "J’accepte"], ["refuse", "Je refuse"]]} {...bind((a) => a.imageRights, (a, v) => { a.imageRights = v; })} />
            </Section>
          </>
        )}

        {step === 1 && (
          <>
            <Section title="Informations sur l’enfant">
              <div className="grid gap-4 sm:grid-cols-3">
                <Text label="Poids" placeholder="Ex. 38 kg" {...bind((a) => a.health.weight, (a, v) => { a.health.weight = v; })} />
                <Text label="Taille" placeholder="Ex. 1,45 m" {...bind((a) => a.health.height, (a, v) => { a.health.height = v; })} />
                <Text label="Pointure" {...bind((a) => a.health.shoeSize, (a, v) => { a.health.shoeSize = v; })} />
              </div>
              <Area label="Coordonnées du médecin traitant (facultatif)" rows={2} {...bind((a) => a.health.doctor, (a, v) => { a.health.doctor = v; })} />
              <div>
                <span className={caption}>Photo récente (facultatif)</span>
                <div className="flex flex-wrap items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- aperçu d'une image locale (data URL) */}
                  {answers.photo && <img src={answers.photo} alt="Photo de l’enfant" className="h-24 w-auto rounded-lg border border-[#ece3f3]" />}
                  <label className={buttonSecondary + " cursor-pointer"}>
                    {answers.photo ? "Changer la photo" : "Ajouter une photo"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      try {
                        const photo = await photoDataUrl(file);
                        update((a) => { a.photo = photo; });
                      } catch (failure) {
                        setState((previous) => ({ ...previous, error: failure.message }));
                      }
                    }} />
                  </label>
                  {answers.photo && <button type="button" onClick={() => update((a) => { a.photo = ""; })} className="text-sm font-bold text-[#9c2a59] underline">Retirer</button>}
                </div>
              </div>
            </Section>
            {[["contact1", "Contact d’urgence 1"], ["contact2", "Contact d’urgence 2"]].map(([key, title]) => (
              <Section key={key} title={title}>
                <div className={grid}>
                  <Text label="Nom et prénom" {...bind((a) => a.health[key].name, (a, v) => { a.health[key].name = v; })} />
                  <Text label="Lien avec l’enfant" {...bind((a) => a.health[key].relation, (a, v) => { a.health[key].relation = v; })} />
                  <Text label="Téléphone" type="tel" inputMode="tel" {...bind((a) => a.health[key].phone, (a, v) => { a.health[key].phone = v; })} />
                  <Text label="Mail" type="email" {...bind((a) => a.health[key].email, (a, v) => { a.health[key].email = v; })} />
                </div>
              </Section>
            ))}
            <Section title="Vaccinations" hint="Recopiez les dates du carnet de vaccination et joignez-en une copie dans les pièces du dossier.">
              <div className="grid gap-4 sm:grid-cols-3">
                {vaccineFields.map((vaccine) => (
                  <Text key={vaccine.key} label={vaccine.label + (vaccine.required ? " (obligatoire)" : "")} placeholder="Date du dernier rappel"
                    {...bind((a) => a.health.vaccines[vaccine.key], (a, v) => { a.health.vaccines[vaccine.key] = v; })} />
                ))}
              </div>
            </Section>
            <Section title="Traitement médical">
              <Choice label="L’enfant suit-il un traitement médical pendant le séjour ?" {...bind((a) => a.health.treatment, (a, v) => { a.health.treatment = v; })} />
              {answers.health.treatment === "oui" && (
                <Area label="Lequel ?" placeholder="Joignez l’ordonnance : aucun médicament ne pourra être pris sans ordonnance." {...bind((a) => a.health.treatmentDetails, (a, v) => { a.health.treatmentDetails = v; })} />
              )}
            </Section>
            <Section title="L’enfant a-t-il déjà eu les maladies suivantes ?">
              <div className="grid gap-4 sm:grid-cols-3">
                {DOSSIER_DISEASES.map((disease) => (
                  <Choice key={disease.key} label={disease.label} {...bind((a) => a.health.diseases[disease.key], (a, v) => { a.health.diseases[disease.key] = v; })} />
                ))}
              </div>
              <Area label="Remarque" rows={2} {...bind((a) => a.health.diseasesRemark, (a, v) => { a.health.diseasesRemark = v; })} />
            </Section>
            <Section title="Allergies">
              <div className="grid gap-4 sm:grid-cols-3">
                <Choice label="Alimentaires" {...bind((a) => a.health.allergies.food, (a, v) => { a.health.allergies.food = v; })} />
                <Choice label="Médicamenteuses" {...bind((a) => a.health.allergies.drugs, (a, v) => { a.health.allergies.drugs = v; })} />
                <Choice label="Asthme" {...bind((a) => a.health.allergies.asthma, (a, v) => { a.health.allergies.asthma = v; })} />
              </div>
              <Text label="Autres allergies" {...bind((a) => a.health.allergies.other, (a, v) => { a.health.allergies.other = v; })} />
              <Area label="Si oui, précisez la cause de l’allergie et la conduite à tenir" {...bind((a) => a.health.allergies.details, (a, v) => { a.health.allergies.details = v; })} />
            </Section>
            <Section title="Renseignements complémentaires">
              <Area label="Difficultés de santé (maladie, accident, crises convulsives, hospitalisation, opération, rééducation), avec les dates et les précautions à prendre"
                {...bind((a) => a.health.difficulties, (a, v) => { a.health.difficulties = v; })} />
              <Area label="Lentilles, lunettes, prothèses auditives ou dentaires… Précisez." rows={2} {...bind((a) => a.health.devices, (a, v) => { a.health.devices = v; })} />
              <div className={grid}>
                <Choice label="L’enfant est-il atteint d’énurésie ?" {...bind((a) => a.health.enuresis, (a, v) => { a.health.enuresis = v; })} />
                <Choice label="L’enfant est-il réglé ?" {...bind((a) => a.health.periods, (a, v) => { a.health.periods = v; })} />
                <Choice label="Suit-il un régime alimentaire particulier ?" {...bind((a) => a.health.diet, (a, v) => { a.health.diet = v; })} />
                {answers.health.diet === "oui"
                  ? <Text label="Lequel ?" {...bind((a) => a.health.dietDetails, (a, v) => { a.health.dietDetails = v; })} /> : <div className="hidden sm:block" />}
                <Choice label="A-t-il un PAI ou une situation de handicap ?" {...bind((a) => a.health.pai, (a, v) => { a.health.pai = v; })} />
                {answers.health.pai === "oui" && <Area label="Précisez" rows={2} {...bind((a) => a.health.paiDetails, (a, v) => { a.health.paiDetails = v; })} />}
              </div>
            </Section>
          </>
        )}

        {step === 2 && (
          <Section title="Charte du participant" hint={"Lisez la charte avec " + childName + " : elle fixe les règles de vie du séjour (cadre légal, comportement, sanctions, effets personnels). Ces questions s’adressent à l’enfant."}>
            <a href={REGISTRATION_DOSSIER_TEMPLATE + "#page=5"} target="_blank" rel="noreferrer" className="inline-block text-sm font-bold text-[#9c2a59] underline">Lire la charte (PDF)</a>
            {DOSSIER_EXPECTATIONS.map((question) => (
              <Area key={question.key} label={question.label} rows={2} {...bind((a) => a.expectations[question.key], (a, v) => { a.expectations[question.key] = v; })} />
            ))}
          </Section>
        )}

        {step === 3 && (
          <Section title="Date et signatures" hint="En signant, vous déclarez exacts les renseignements du dossier, autorisez la direction du séjour à prendre les mesures nécessaires en cas d’urgence et vous engagez à respecter la fiche d’inscription. L’enfant s’engage à respecter la charte.">
            <Text label="Date" type="date" className="max-w-xs" {...bind((a) => a.signedOn, (a, v) => { a.signedOn = v; })} />
            <div className={grid}>
              <SignaturePad id="signature-legal1" label={"Responsable 1" + (fullName(answers.legal1) ? " : " + fullName(answers.legal1) : "")} {...bind((a) => a.signatures.legal1, (a, v) => { a.signatures.legal1 = v; })} />
              <SignaturePad id="signature-minor" label={"Enfant : " + childName} {...bind((a) => a.signatures.minor, (a, v) => { a.signatures.minor = v; })} />
              {fullName(answers.legal2) && (
                <SignaturePad id="signature-legal2" label={"Responsable 2 : " + fullName(answers.legal2) + " (facultatif)"} {...bind((a) => a.signatures.legal2, (a, v) => { a.signatures.legal2 = v; })} />
              )}
            </div>
          </Section>
        )}
      </div>

      {state.missing.length > 0 && (
        <div role="alert" className="mt-5 rounded-xl border border-[#f6dfa4] bg-[#fff8e6] p-3 text-sm text-[#855609]">
          <p className="font-bold">Pour envoyer le dossier, il manque :</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {state.missing.map((item) => (
              <li key={item.label}>
                {item.label} <button type="button" className="font-bold underline" onClick={() => goTo(item.step)}>({STEPS[item.step]})</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {state.verify && (
        <div className="mt-5 rounded-xl border border-[#ece3f3] bg-white p-3">
          <p className="mb-2 text-sm text-[#24173D]">Pour envoyer le dossier, confirmez d’abord votre accès aux pièces du dossier.</p>
          <FamilyDocumentVerification url={url} canVerify={state.verify.canVerify} onVerified={() => { setState((previous) => ({ ...previous, verify: null })); send(); }} />
        </div>
      )}
      {state.error && <p role="alert" className="mt-4 text-sm text-red-700">{state.error}</p>}
      {state.notice && <p role="status" className="mt-4 text-sm font-bold text-green-800">{state.notice}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#ece3f3] pt-4">
        <div className="flex gap-2">
          {step > 0 && <button type="button" className={buttonSecondary} onClick={() => goTo(step - 1)}>Précédent</button>}
          {step < STEPS.length - 1 && <button type="button" className={buttonPrimary} onClick={() => goTo(step + 1)}>Suivant</button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} disabled={Boolean(state.busy)} onClick={download}>
            {state.busy === "download" ? "Création du PDF…" : "Télécharger le PDF"}
          </button>
          {step === STEPS.length - 1 && !sent && (
            <button type="button" className={buttonPrimary} disabled={Boolean(state.busy)} onClick={send}>
              {state.busy === "send" ? "Envoi en cours…" : "Envoyer le dossier à ColoCrew"}
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-[#6b5c7b]">Vos réponses sont gardées sur cet appareil jusqu’à l’envoi du dossier.</p>
    </div>
  );
}
