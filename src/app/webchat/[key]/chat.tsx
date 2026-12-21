"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Content = { type: string; text?: string; url?: string; caption?: string; buttons?: { id: string; title: string }[] };
type Msg = { id: number; direction: "in" | "out"; content: Content; createdAt: string };
type Config = { title: string; greeting: string; color: string };

const storageKey = (k: string) => `brix_webchat_${k}`;
function readToken(k: string) {
  try {
    return localStorage.getItem(storageKey(k));
  } catch {
    return null;
  }
}
function saveToken(k: string, t: string) {
  try {
    localStorage.setItem(storageKey(k), t);
  } catch {
    /* private mode: the chat still works for this page view */
  }
}

export function Chat({ chatKey }: { chatKey: string }) {
  const api = `/api/webchat/${chatKey}`;
  const [config, setConfig] = useState<Config | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);

  const merge = useCallback((incoming: Msg[]) => {
    if (!incoming.length) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const next = [...prev, ...incoming.filter((m) => !seen.has(m.id))].sort((a, b) => a.id - b.id);
      lastId.current = next.at(-1)?.id ?? lastId.current;
      return next;
    });
  }, []);

  // Start or resume the session.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`${api}/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: readToken(chatKey) }),
      });
      if (!res.ok) return setError("Chat is unavailable right now.");
      const data = (await res.json()) as { token: string; config: Config; messages: Msg[] };
      if (cancelled) return;
      saveToken(chatKey, data.token);
      setConfig(data.config);
      setToken(data.token);
      merge(data.messages);
    })();
    return () => {
      cancelled = true;
    };
  }, [api, chatKey, merge]);

  // Live updates, once the visitor has a conversation.
  const started = messages.length > 0;
  useEffect(() => {
    if (!token || !started) return;
    const fetchNew = async () => {
      const res = await fetch(`${api}/messages?token=${encodeURIComponent(token)}&after=${lastId.current}`);
      if (res.ok) merge(((await res.json()) as { messages: Msg[] }).messages);
    };
    const es = new EventSource(`${api}/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = () => void fetchNew();
    es.onopen = () => void fetchNew(); // catch up after reconnects
    return () => es.close();
  }, [api, token, started, merge]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function send(body: { text: string; ref?: string } | { buttonId: string; title: string }) {
    if (!token) return;
    // An entry-point link (?ref=) applies to the visitor's first message only.
    if ("text" in body && messages.length === 0) {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref) body = { ...body, ref };
    }
    setSending(true);
    setError(null);
    const res = await fetch(`${api}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, ...body }),
    });
    setSending(false);
    if (!res.ok) return setError(res.status === 429 ? "You're sending messages too quickly." : "Message failed to send.");
    const latest = await fetch(`${api}/messages?token=${encodeURIComponent(token)}&after=${lastId.current}`);
    if (latest.ok) merge(((await latest.json()) as { messages: Msg[] }).messages);
  }

  const color = config?.color ?? "#1e3a8a";
  // Only the newest bot message's buttons are tappable.
  const lastOut = [...messages].reverse().find((m) => m.direction === "out");
  const lastIsOut = messages.at(-1)?.direction === "out";

  return (
    <div className="flex h-dvh flex-col bg-white text-[15px]">
      <header className="flex items-center gap-3 px-4 py-3 text-white" style={{ background: color }}>
        <div className="grid size-8 place-items-center rounded-full bg-white/20 font-semibold">{config?.title.slice(0, 1) ?? "·"}</div>
        <div className="font-medium">{config?.title ?? "Chat"}</div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-gray-50 px-3 py-4">
        {config?.greeting ? <Bubble side="out">{config.greeting}</Bubble> : null}
        {messages.map((m) => (
          <div key={m.id} className="space-y-1.5">
            {m.content.type === "image" && m.content.url ? (
              <div className={m.direction === "in" ? "flex justify-end" : "flex"}>
                {/* eslint-disable-next-line @next/next/no-img-element -- bot-provided media */}
                <img src={m.content.url} alt="" className="max-h-64 max-w-[80%] rounded-2xl border border-gray-200 object-cover" />
              </div>
            ) : null}
            {m.content.type === "video" && m.content.url ? (
              <div className="flex">
                <video src={m.content.url} controls preload="metadata" className="max-h-64 max-w-[80%] rounded-2xl border border-gray-200" />
              </div>
            ) : null}
            {m.content.type === "audio" && m.content.url ? <audio src={m.content.url} controls preload="metadata" className="max-w-[80%]" /> : null}
            {m.content.type === "file" && m.content.url ? (
              <a href={m.content.url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm underline">
                📄 Open file
              </a>
            ) : null}
            {m.content.text || m.content.caption ? (
              <Bubble side={m.direction} color={color}>
                {m.content.text ?? m.content.caption}
              </Bubble>
            ) : null}
            {m.direction === "out" && m.content.buttons?.length ? (
              <div className="flex flex-wrap gap-2 pl-1">
                {m.content.buttons.map((b) => (
                  <button
                    key={b.id}
                    disabled={sending || m !== lastOut || !lastIsOut}
                    onClick={() => send({ buttonId: b.id, title: b.title })}
                    className="rounded-full border bg-white px-3.5 py-1.5 text-sm font-medium disabled:opacity-40"
                    style={{ borderColor: color, color }}
                  >
                    {b.title}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        <div ref={bottom} />
      </div>

      {error ? <p className="bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p> : null}
      <form
        className="flex gap-2 border-t border-gray-200 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          setText("");
          void send({ text: t });
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          placeholder="Type a message…"
          className="min-w-0 flex-1 rounded-full border border-gray-300 px-4 py-2 outline-none focus:border-gray-500"
          disabled={!token}
          aria-label="Message"
        />
        <button
          disabled={!token || !text.trim()}
          className="rounded-full px-4 py-2 font-medium text-white disabled:opacity-40"
          style={{ background: color }}
        >
          Send
        </button>
      </form>
    </div>
  );
}

function Bubble({ side, color, children }: { side: "in" | "out"; color?: string; children: React.ReactNode }) {
  const mine = side === "in"; // "in" = sent by the visitor
  return (
    <div className={mine ? "flex justify-end" : "flex"}>
      <div
        className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 ${
          mine ? "text-white" : "border border-gray-200 bg-white text-gray-900"
        }`}
        style={mine ? { background: color } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
