"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { formatDate, formatRecent } from "@/lib/dates";
import type { ConversationDetail, ConversationSummary, InboxFilter } from "@/lib/inbox";
import {
  addContactTag,
  assign,
  markRead,
  removeContactTag,
  sendFlow,
  sendReply,
  setContactField,
  setMode,
  setStatus,
} from "./actions";

type Member = { id: number; name: string; email: string };
type Flow = { id: number; name: string };

const FILTERS: { id: InboxFilter; label: string }[] = [
  { id: "open", label: "All open" },
  { id: "mine", label: "Mine" },
  { id: "human", label: "Needs human" },
  { id: "archived", label: "Archived" },
];

export function Inbox(props: {
  wsId: string;
  /** The account's time zone; every time in the inbox is shown in it. */
  timezone: string;
  currentUserId: number;
  readOnly: boolean;
  initialConversations: ConversationSummary[];
  initialSelected?: number | null;
  members: Member[];
  flows: Flow[];
}) {
  const { wsId } = props;
  const [filter, setFilter] = useState<InboxFilter>("open");
  const [list, setList] = useState(props.initialConversations);
  const [selected, setSelected] = useState<number | null>(props.initialSelected ?? props.initialConversations[0]?.id ?? null);
  // Below md only one pane fits: the list, or the open conversation.
  const [mobileThread, setMobileThread] = useState(props.initialSelected != null);
  // Below xl the contact details open as an overlay instead of a fixed column.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const selectedRef = useRef(selected);
  const filterRef = useRef(filter);
  useEffect(() => {
    selectedRef.current = selected;
    filterRef.current = filter;
  }, [selected, filter]);

  const loadList = useCallback(
    async (f: InboxFilter = filterRef.current) => {
      const res = await fetch(`/api/workspaces/${wsId}/conversations?filter=${f}`);
      if (res.ok) setList(((await res.json()) as { conversations: ConversationSummary[] }).conversations);
    },
    [wsId],
  );

  const loadDetail = useCallback(
    async (id: number) => {
      const res = await fetch(`/api/workspaces/${wsId}/conversations/${id}`);
      if (res.ok && selectedRef.current === id) setDetail((await res.json()) as ConversationDetail);
    },
    [wsId],
  );

  // Live updates: refetch whatever changed.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource(`/api/workspaces/${wsId}/stream`);
    es.onmessage = (ev) => {
      const e = JSON.parse(ev.data) as { conversationId: number };
      if (e.conversationId === selectedRef.current) void loadDetail(e.conversationId);
      clearTimeout(timer);
      timer = setTimeout(() => void loadList(), 250);
    };
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, [wsId, loadDetail, loadList]);

  useEffect(() => {
    if (selected === null) return;
    void loadDetail(selected);
    if (!props.readOnly) void markRead(wsId, selected).then(() => loadList());
  }, [selected, wsId, loadDetail, loadList, props.readOnly]);

  function act(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Something went wrong.");
      if (selectedRef.current) await loadDetail(selectedRef.current);
      await loadList();
    });
  }

  const current = detail && detail.conversation.id === selected ? detail : null;

  return (
    <div className="card-shadow flex h-[calc(100dvh-5.5rem)] overflow-hidden rounded-2xl border border-border sm:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-7.5rem)]">
      {/* Conversation list */}
      <section className={`${mobileThread ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-border bg-surface md:w-72 xl:w-80`}>
        <div className="flex gap-1 overflow-x-auto border-b border-border p-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setFilter(f.id);
                void loadList(f.id);
              }}
              aria-pressed={filter === f.id}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-brand ${filter === f.id ? "bg-brand text-white" : "text-muted hover:bg-gray-100"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <ul className="flex-1 overflow-y-auto">
          {list.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => {
                  setSelected(c.id);
                  setMobileThread(true);
                }}
                className={`w-full border-b border-border px-4 py-3 text-left hover:bg-gray-50 ${selected === c.id ? "bg-brand/5" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{c.contactName || "Unknown"}</span>
                  <span className="shrink-0 text-xs text-muted">{c.lastMessageAt ? formatRecent(c.lastMessageAt, props.timezone) : ""}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">{c.preview}</span>
                  {c.unread > 0 ? (
                    <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{c.unread}</span>
                  ) : null}
                </div>
                <div className="mt-1 flex gap-1.5 text-[10px] uppercase tracking-wide text-muted">
                  <span>{c.channel}</span>
                  {c.mode === "human" ? <span className="text-amber-700">· human</span> : null}
                </div>
              </button>
            </li>
          ))}
          {list.length === 0 ? <li className="p-6 text-center text-sm text-muted">No conversations here.</li> : null}
        </ul>
      </section>

      {/* Thread */}
      <section className={`${mobileThread ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col bg-background`}>
        {current ? (
          <Thread
            timezone={props.timezone}
            key={current.conversation.id}
            detail={current}
            members={props.members}
            flows={props.flows}
            readOnly={props.readOnly}
            pending={pending}
            error={error}
            currentUserId={props.currentUserId}
            onBack={() => setMobileThread(false)}
            onDetails={() => setDetailsOpen(true)}
            onReply={(text) => act(() => sendReply(wsId, current.conversation.id, text))}
            onMode={(m) => act(() => setMode(wsId, current.conversation.id, m))}
            onStatus={(s) => act(() => setStatus(wsId, current.conversation.id, s))}
            onAssign={(u) => act(() => assign(wsId, current.conversation.id, u))}
            onSendFlow={(f) => act(() => sendFlow(wsId, current.conversation.id, f))}
          />
        ) : (
          <div className="grid flex-1 place-items-center text-sm text-muted">
            {selected ? "Loading…" : "Select a conversation"}
          </div>
        )}
      </section>

      {/* Contact */}
      {current ? (
        <ContactPanel
          timezone={props.timezone}
          detail={current}
          open={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          readOnly={props.readOnly}
          onAddTag={(t) => act(() => addContactTag(wsId, current.conversation.id, t))}
          onRemoveTag={(t) => act(() => removeContactTag(wsId, current.conversation.id, t))}
          onSetField={(f, v) => act(() => setContactField(wsId, current.conversation.id, f, v))}
        />
      ) : null}
    </div>
  );
}

function Thread(props: {
  timezone: string;
  detail: ConversationDetail;
  members: Member[];
  flows: Flow[];
  readOnly: boolean;
  pending: boolean;
  error: string | null;
  currentUserId: number;
  onBack: () => void;
  onDetails: () => void;
  onReply: (text: string) => void;
  onMode: (m: "bot" | "human") => void;
  onStatus: (s: "open" | "archived") => void;
  onAssign: (userId: number | null) => void;
  onSendFlow: (flowId: number) => void;
}) {
  const { detail: d } = props;
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [d.messages.length]);

  const human = d.conversation.mode === "human";
  return (
    <>
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2.5">
        <button
          type="button"
          onClick={props.onBack}
          aria-label="Back to conversations"
          className="-ml-2 grid size-9 place-items-center rounded-md text-foreground hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-brand md:hidden"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <div className="mr-auto min-w-0">
          <p className="truncate font-medium">{d.contact.name || "Unknown"}</p>
          <p className="text-xs text-muted">
            {d.contact.channel} · {human ? "Human is handling this chat" : "Bot is handling this chat"}
          </p>
        </div>
        <button
          type="button"
          onClick={props.onDetails}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand xl:hidden"
        >
          Details
        </button>
        {!props.readOnly ? (
          <>
            <select
              aria-label="Assign to"
              className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
              value={d.conversation.assignedUserId ?? ""}
              onChange={(e) => props.onAssign(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Unassigned</option>
              {props.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === props.currentUserId ? "Me" : m.name || m.email}
                </option>
              ))}
            </select>
            {props.flows.length ? (
              <select
                aria-label="Send a flow"
                className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
                value=""
                onChange={(e) => e.target.value && props.onSendFlow(Number(e.target.value))}
              >
                <option value="">Send flow…</option>
                {props.flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              onClick={() => props.onMode(human ? "bot" : "human")}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-gray-50"
            >
              {human ? "Hand back to bot" : "Take over"}
            </button>
            <button
              onClick={() => props.onStatus(d.conversation.status === "open" ? "archived" : "open")}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-gray-50"
            >
              {d.conversation.status === "open" ? "Archive" : "Reopen"}
            </button>
          </>
        ) : null}
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4 sm:px-6">
        {d.messages.map((m) => {
          if (m.senderType === "system") {
            return (
              <p key={m.id} className="py-1 text-center text-xs italic text-muted">
                {m.content.text} · {formatRecent(m.createdAt, props.timezone)}
              </p>
            );
          }
          const mine = m.direction === "out";
          return (
            <div key={m.id} className={mine ? "flex flex-col items-end" : "flex flex-col items-start"}>
              {m.content.type === "image" && m.content.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- message media
                <img src={m.content.url} alt="" className="mb-1 max-h-56 max-w-xs rounded-xl border border-border object-cover" />
              ) : null}
              {m.content.type === "video" && m.content.url ? (
                <video src={m.content.url} controls preload="metadata" className="mb-1 max-h-56 max-w-xs rounded-xl border border-border" />
              ) : null}
              {m.content.type === "audio" && m.content.url ? <audio src={m.content.url} controls preload="metadata" className="mb-1 max-w-xs" /> : null}
              {m.content.type === "file" && m.content.url ? (
                <a href={m.content.url} target="_blank" rel="noopener noreferrer" className="mb-1 rounded-xl border border-border bg-surface px-3 py-2 text-sm underline">
                  📄 Open file
                </a>
              ) : null}
              {m.content.text || m.content.caption ? (
                <div
                  className={`max-w-[70%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm ${
                    !mine ? "border border-border bg-surface" : m.senderType === "bot" ? "bg-brand/10 text-foreground" : "bg-brand text-white"
                  }`}
                >
                  {m.content.text ?? m.content.caption}
                </div>
              ) : null}
              {m.content.buttons?.length ? (
                <div className="mt-1 flex flex-wrap justify-end gap-1">
                  {m.content.buttons.map((b) => (
                    <span key={b.id} className="rounded-full border border-brand/40 px-2.5 py-0.5 text-xs text-brand">
                      {b.title}
                    </span>
                  ))}
                </div>
              ) : null}
              <span className="mt-0.5 text-[11px] text-muted">
                {mine ? (m.senderType === "bot" ? "Bot" : m.senderName || "Agent") + " · " : ""}
                {formatRecent(m.createdAt, props.timezone)}
                {m.status === "failed" ? <span className="text-red-600"> · failed: {m.error}</span> : null}
              </span>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      {props.error ? <p className="bg-red-50 px-4 py-2 text-sm text-red-700">{props.error}</p> : null}
      {!props.readOnly ? (
        <form
          className="flex items-end gap-2 border-t border-border bg-surface p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            props.onReply(text);
            setText("");
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            maxLength={4096}
            placeholder={human ? "Reply…  (Enter to send, Shift+Enter for a new line)" : "Reply to take over from the bot…"}
            className="min-h-[2.75rem] flex-1 resize-none rounded-md border border-border px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <button disabled={props.pending || !text.trim()} className="btn-shine rounded-full bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            Send
          </button>
        </form>
      ) : null}
    </>
  );
}

function ContactPanel(props: {
  timezone: string;
  detail: ConversationDetail;
  open: boolean;
  onClose: () => void;
  readOnly: boolean;
  onAddTag: (t: string) => void;
  onRemoveTag: (t: string) => void;
  onSetField: (field: string, value: string) => void;
}) {
  const c = props.detail.contact;
  const [tag, setTag] = useState("");
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const fields = Object.entries(c.fields);

  return (
    <aside
      aria-label="Contact details"
      className={`${props.open ? "fixed inset-y-0 right-0 z-30 block w-80 max-w-[90vw] shadow-xl" : "hidden"} shrink-0 overflow-y-auto border-l border-border bg-surface p-4 text-sm xl:static xl:z-auto xl:block xl:w-72 xl:max-w-none xl:shadow-none`}
    >
      <button
        type="button"
        onClick={props.onClose}
        aria-label="Close details"
        className="mb-2 ml-auto grid size-9 place-items-center rounded-md text-muted hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-brand xl:hidden"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <div className="mb-4">
        <div className="mb-2 grid size-12 place-items-center rounded-full bg-brand/10 text-lg font-semibold text-brand">
          {(c.name || "?").slice(0, 1).toUpperCase()}
        </div>
        <p className="font-medium">{c.name || "Unknown"}</p>
        <p className="text-xs text-muted">
          {c.channel} · since {formatDate(c.createdAt, props.timezone)}
        </p>
      </div>

      <dl className="mb-5 space-y-1.5">
        <Row label="Email" value={c.email} />
        <Row label="Phone" value={c.phone} />
        <Row label="Subscribed" value={c.subscribed ? "Yes" : "No"} />
      </dl>

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Tags</h3>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {c.tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs">
            {t}
            {!props.readOnly ? (
              <button aria-label={`Remove tag ${t}`} onClick={() => props.onRemoveTag(t)} className="text-muted hover:text-red-600">
                ×
              </button>
            ) : null}
          </span>
        ))}
        {c.tags.length === 0 ? <span className="text-xs text-muted">No tags</span> : null}
      </div>
      {!props.readOnly ? (
        <form
          className="mb-5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tag.trim()) return;
            props.onAddTag(tag);
            setTag("");
          }}
        >
          <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Add tag" className="min-w-0 flex-1 rounded-md border border-border px-2 py-1 text-xs" />
          <button className="rounded-md border border-border px-2 text-xs">Add</button>
        </form>
      ) : null}

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Custom fields</h3>
      <dl className="mb-2 space-y-1.5">
        {fields.map(([k, v]) => (
          <Row key={k} label={k} value={String(v)} />
        ))}
        {fields.length === 0 ? <p className="text-xs text-muted">None yet</p> : null}
      </dl>
      {!props.readOnly ? (
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!field.trim()) return;
            props.onSetField(field, value);
            setField("");
            setValue("");
          }}
        >
          <input value={field} onChange={(e) => setField(e.target.value)} placeholder="Field name" className="w-full rounded-md border border-border px-2 py-1 text-xs" />
          <div className="flex gap-1.5">
            <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value (empty clears)" className="min-w-0 flex-1 rounded-md border border-border px-2 py-1 text-xs" />
            <button className="rounded-md border border-border px-2 text-xs">Set</button>
          </div>
        </form>
      ) : null}
    </aside>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="truncate text-right">{value || "—"}</dd>
    </div>
  );
}
