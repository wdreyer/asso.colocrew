"use client";

import { useEffect, useRef } from "react";

const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export default function WebChatMessages({ messages, ownSide, className, empty }) {
  const list = useRef(null);
  const lastSequence = messages.at(-1)?.sequence;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastSequence]);

  return (
    <div ref={list} className={"overflow-y-auto px-4 py-3 " + className} role="log" aria-label="Messages de la conversation">
      {messages.length === 0 && <p className="m-0 text-sm text-[#665c79]">{empty}</p>}
      {messages.map((message) => {
        const mine = message.side === ownSide;
        const timestamp = message.createdAt?.toMillis?.() ?? message.createdAt;
        return (
          <div key={message.sequence} className={"mb-3 flex " + (mine ? "justify-end" : "justify-start")}>
            <div className={"max-w-[88%] min-w-0 rounded-xl px-3 py-2 text-sm " + (mine ? "bg-[#f8e8f1] text-[#321832]" : "bg-[#f0edf6] text-[#271c3d]")}>
              <div className="mb-0.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-[#675978]">
                <strong>{mine ? "Vous" : message.side === "team" ? "ColoCrew" : "Famille"}</strong>
                {Number.isFinite(timestamp) && <time dateTime={new Date(timestamp).toISOString()}>{time.format(timestamp)}</time>}
              </div>
              <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
