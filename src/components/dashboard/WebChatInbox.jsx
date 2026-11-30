"use client";

import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import WebChatMessages from "@/src/components/chat/WebChatMessages";
import { dashboardFetch } from "@/src/lib/dashboardFetch";
import { db } from "@/src/lib/firebase";
import { CHAT_MESSAGE_MAX, CHAT_PAGE_SIZE, CHAT_THREADS } from "@/src/lib/webChat";

const dateLabel = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});

const alertLabels = {
  pending: "Alerte en cours", accepted: "Alerte acceptée par WhatsApp", failed: "Échec de l’alerte WhatsApp",
  limit: "Limite quotidienne d’alertes atteinte", unconfigured: "Alertes WhatsApp à configurer",
};

function Conversation({ thread }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(null);

  useEffect(() => onSnapshot(
    query(collection(db, CHAT_THREADS, thread.id, "messages"), orderBy("sequence", "desc"), limit(CHAT_PAGE_SIZE)),
    (snapshot) => setMessages(snapshot.docs.map((entry) => entry.data()).reverse()),
    () => setLoadError(true),
  ), [thread.id]);

  async function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    const input = pending?.text === text ? pending : { text, key: crypto.randomUUID() };
    setPending(input);
    setSending(true);
    setError("");
    try {
      const response = await dashboardFetch("/api/dashboard/chat/" + thread.id, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      setDraft("");
      setPending(null);
    } catch (sendError) {
      setError(sendError.message || "Réponse non envoyée.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="dash-section min-w-0 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eee6f4] px-4 py-3">
        <h2 className="m-0 text-base font-bold">Conversation avec une famille</h2>
        <p className="m-0 text-xs text-[#645c79]">{alertLabels[thread.alertStatus]}</p>
      </header>
      {loadError
        ? <p className="p-4" role="alert">Impossible de charger cette conversation.</p>
        : <WebChatMessages messages={messages} ownSide="team" className="h-[min(22rem,55vh)]" empty="Chargement des messages…" />}
      <form onSubmit={submit} className="grid gap-2 border-t border-[#eee6f4] p-4">
        <label htmlFor="dashboard-webchat-reply" className="sr-only">Votre réponse</label>
        <textarea id="dashboard-webchat-reply" rows={3} required maxLength={CHAT_MESSAGE_MAX}
          value={draft} onChange={(event) => setDraft(event.target.value)} disabled={sending}
          placeholder="Écrivez votre réponse…" className="dash-input w-full resize-y"
        />
        {error && <p role="alert" className="m-0 text-sm text-[#a61c47]">{error}</p>}
        <button type="submit" disabled={sending || !draft.trim()} className="dash-btn dash-btn-primary justify-self-end">
          {sending ? "Envoi…" : "Répondre"}
        </button>
      </form>
    </section>
  );
}

export default function WebChatInbox({ alertsConfigured }) {
  const [threads, setThreads] = useState(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => onSnapshot(
    query(collection(db, CHAT_THREADS), orderBy("updatedAt", "desc"), limit(100)),
    (snapshot) => {
      const incoming = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
      setThreads(incoming);
      setSelected((current) => incoming.some((thread) => thread.id === current) ? current : incoming[0]?.id || "");
    },
    () => setError(true),
  ), []);

  const thread = threads?.find((entry) => entry.id === selected);

  return (
    <div className="dash-page">
      <header className="dash-page-header">
        <h1>Chat du site</h1>
        <p>{alertsConfigured ? "Alertes WhatsApp configurées" : "Alertes WhatsApp en attente de configuration"}</p>
      </header>
      {error && <p role="alert">Impossible de charger la boîte de réception.</p>}
      {!threads && !error && <p>Chargement…</p>}
      {threads?.length === 0 && <p className="dash-section p-4">Aucune conversation pour le moment.</p>}
      {thread && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(13rem,1fr)_minmax(0,2fr)]">
          <div className="dash-section max-h-[17rem] divide-y divide-[#eee6f4] overflow-y-auto lg:max-h-[65vh]" aria-label="Conversations">
            {threads.map((entry) => (
              <button type="button" key={entry.id} onClick={() => setSelected(entry.id)} aria-pressed={entry.id === selected}
                className={"grid w-full gap-1 px-4 py-3 text-left hover:bg-[#faf4fc] " + (entry.id === selected ? "bg-[#f8eaf4]" : "")}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <strong className={"text-sm " + (entry.awaitingReply ? "text-[#a82d61]" : "text-[#645c79]")}>
                    {entry.awaitingReply ? "À répondre" : "Répondu"}
                  </strong>
                  {entry.updatedAt && <span className="text-xs text-[#645c79]">{dateLabel.format(entry.updatedAt.toDate())}</span>}
                </span>
                <span className="truncate text-sm text-[#271c3d]">{entry.preview}</span>
              </button>
            ))}
          </div>
          <Conversation key={thread.id} thread={thread} />
        </div>
      )}
    </div>
  );
}
