"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import WebChatMessages from "@/src/components/chat/WebChatMessages";
import { CHAT_MESSAGE_MAX } from "@/src/lib/webChat";

const POLL_MS = 8000;

export default function VisitorWebChat() {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const [hasThread, setHasThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const cursor = useRef(0);
  const pending = useRef(null);

  const merge = useCallback((entries) => {
    if (!entries.length) return;
    setHasThread(true);
    setMessages((current) => [...new Map([...current, ...entries].map((message) => [message.sequence, message])).values()]
      .sort((a, b) => a.sequence - b.sequence));
  }, []);

  const refresh = useCallback(async (signal) => {
    try {
      const response = await fetch("/api/chat?after=" + cursor.current, { cache: "no-store", signal });
      if (!response.ok) throw new Error();
      const { messages: entries } = await response.json();
      if (signal.aborted) return;
      cursor.current = Math.max(cursor.current, entries.at(-1)?.sequence || 0);
      merge(entries);
      setReady(true);
    } catch {
      if (!signal.aborted) setReady(true);
    }
  }, [merge]);

  useEffect(() => {
    const abort = new AbortController();
    refresh(abort.signal);
    return () => abort.abort();
  }, [refresh]);

  useEffect(() => {
    if (!hasThread) return;
    const abort = new AbortController();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh(abort.signal);
    }, POLL_MS);
    return () => { window.clearInterval(timer); abort.abort(); };
  }, [hasThread, refresh]);

  async function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (pending.current?.text !== text) pending.current = { text, key: crypto.randomUUID() };
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending.current),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      merge([result.message]);
      pending.current = null;
      setDraft("");
    } catch (sendError) {
      setError(sendError.message || "Le message n’a pas pu être envoyé. Réessayez.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <WebChatMessages messages={messages} ownSide="visitor"
        className="h-[min(14rem,34dvh)] bg-[#fdfbff]"
        empty={ready ? "Bonjour ! Comment peut-on vous aider ?" : "Chargement de la conversation…"}
      />
      <form onSubmit={submit} className="grid gap-2 border-t border-[#eee6f4] px-3 py-3">
        <label htmlFor="colocrew-chat-message" className="sr-only">Votre message</label>
        <textarea id="colocrew-chat-message" rows={2} required maxLength={CHAT_MESSAGE_MAX}
          value={draft} onChange={(event) => setDraft(event.target.value)} disabled={sending}
          placeholder="Écrivez votre message…"
          className="w-full resize-y rounded-lg border border-[#dcd1e8] bg-white p-2.5 text-base text-[#24173d] outline-none focus:border-[#B8336A]"
        />
        {error && <p role="alert" className="m-0 text-xs text-[#a61c47]">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 max-w-[10rem] text-xs text-[#645c79]">Conversation disponible sur ce navigateur.</p>
          <button type="submit" disabled={!ready || sending || !draft.trim()}
            className="min-h-9 rounded-full bg-[#a82d61] px-4 text-sm font-semibold text-white hover:bg-[#8f2451] disabled:opacity-55">
            {sending ? "Envoi…" : "Envoyer"}
          </button>
        </div>
      </form>
    </div>
  );
}
