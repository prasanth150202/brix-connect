"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { addContactToPipeline, moveCard, removeCard, saveStages, searchContacts, updateCard } from "../actions";

type Stage = { id: string; name: string };
const CARD_MIME = "application/x-brix-card";
type Card = {
  id: number;
  contactId: number;
  stageId: string;
  value: number | null;
  note: string;
  name: string;
  channel: string;
  conversationId: number | null;
};

export function Board(props: {
  wsId: string;
  pipelineId: number;
  name: string;
  stages: Stage[];
  cards: Card[];
  canEdit: boolean;
  canManage: boolean;
  currency: string;
}) {
  const [cards, setCards] = useState(props.cards);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingStages, setEditingStages] = useState(false);
  const [, start] = useTransition();
  // When the server sends fresh cards (after any change), adopt them.
  const [serverCards, setServerCards] = useState(props.cards);
  if (serverCards !== props.cards) {
    setServerCards(props.cards);
    setCards(props.cards);
  }

  const fmt = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: props.currency, maximumFractionDigits: 0 }).format(v / 100);

  function drop(stageId: string, draggedId: number | null) {
    const card = cards.find((c) => c.contactId === draggedId);
    setDragging(null);
    setOver(null);
    if (!card || card.stageId === stageId) return;
    const before = cards;
    setCards(cards.map((c) => (c.contactId === card.contactId ? { ...c, stageId } : c))); // optimistic
    start(async () => {
      const r = await moveCard(props.wsId, props.pipelineId, card.contactId, stageId);
      if (r.error) {
        setCards(before);
        setError(r.error);
      }
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 px-6 py-3">
        {props.canEdit ? <AddContact wsId={props.wsId} pipelineId={props.pipelineId} onError={setError} /> : null}
        {props.canManage ? (
          <button onClick={() => setEditingStages(!editingStages)} className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-gray-50">
            {editingStages ? "Close" : "Edit stages"}
          </button>
        ) : null}
        {error ? <span className="text-sm text-red-600">{error}</span> : null}
      </div>
      {editingStages ? <StageEditor {...props} onDone={() => setEditingStages(false)} /> : null}

      <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pb-6">
        {props.stages.map((stage) => {
          const inStage = cards.filter((c) => c.stageId === stage.id);
          const total = inStage.reduce((sum, c) => sum + (c.value ?? 0), 0);
          return (
            <section
              key={stage.id}
              aria-label={stage.name}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(CARD_MIME)) return;
                e.preventDefault();
                setOver(stage.id);
              }}
              onDragLeave={() => setOver((o) => (o === stage.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                // The dragged card travels in the drag data, so this works even mid-render.
                drop(stage.id, Number(e.dataTransfer.getData(CARD_MIME)) || dragging);
              }}
              className={`flex w-72 shrink-0 flex-col rounded-xl bg-gray-100 ${over === stage.id ? "ring-2 ring-brand" : ""}`}
            >
              <header className="flex items-baseline justify-between px-3 pt-3 pb-2">
                <span className="text-sm font-semibold">
                  {stage.name} <span className="font-normal text-muted">{inStage.length}</span>
                </span>
                {total ? <span className="text-xs text-muted">{fmt(total)}</span> : null}
              </header>
              <ul className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
                {inStage.map((c) => (
                  <CardItem
                    key={c.id}
                    card={c}
                    wsId={props.wsId}
                    canEdit={props.canEdit}
                    fmt={fmt}
                    onDragStart={() => setDragging(c.contactId)}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    onRemove={() => {
                      setCards(cards.filter((x) => x.id !== c.id));
                      start(() => removeCard(props.wsId, c.id));
                    }}
                  />
                ))}
                {inStage.length === 0 ? <li className="py-6 text-center text-xs text-muted">Drop contacts here</li> : null}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CardItem(props: {
  card: Card;
  wsId: string;
  canEdit: boolean;
  fmt: (v: number) => string;
  onDragStart: () => void;
  onDragEnd: () => void;
  onRemove: () => void;
}) {
  const c = props.card;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(c.value !== null ? String(c.value / 100) : "");
  const [note, setNote] = useState(c.note);
  const [pending, start] = useTransition();
  return (
    <li
      draggable={props.canEdit}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(CARD_MIME, String(c.contactId));
        props.onDragStart();
      }}
      onDragEnd={props.onDragEnd}
      className="cursor-grab rounded-lg border border-border bg-surface p-3 text-sm shadow-sm active:cursor-grabbing"
    >
      <button type="button" className="block w-full text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="block font-medium">{c.name || "Unknown"}</span>
        <span className="mt-0.5 flex justify-between text-xs text-muted">
          <span>{c.channel}</span>
          {c.value ? <span className="font-medium text-foreground">{props.fmt(c.value)}</span> : null}
        </span>
        {c.note && !open ? <span className="mt-1 block truncate text-xs text-muted">{c.note}</span> : null}
      </button>
      {open ? (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={!props.canEdit}
            inputMode="decimal"
            placeholder="Deal value"
            className="w-full rounded-md border border-border px-2 py-1 text-xs"
            aria-label="Deal value"
          />
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={!props.canEdit}
            rows={2}
            placeholder="Note"
            className="w-full rounded-md border border-border px-2 py-1 text-xs"
            aria-label="Note"
          />
          <div className="flex items-center justify-between text-xs">
            <Link href={`/app/${props.wsId}/inbox${c.conversationId ? `?c=${c.conversationId}` : ""}`} className="text-link hover:underline">
              Open chat
            </Link>
            {props.canEdit ? (
              <span className="flex gap-3">
                <button type="button" onClick={props.onRemove} className="text-red-600 hover:underline">
                  Remove
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => start(() => updateCard(props.wsId, c.id, value.trim() ? Number(value) : null, note))}
                  className="font-medium text-link hover:underline"
                >
                  {pending ? "Saving…" : "Save"}
                </button>
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

function AddContact({ wsId, pipelineId, onError }: { wsId: string; pipelineId: number; onError: (e: string | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: number; name: string; channel: string; phone: string | null }[]>([]);
  const [, start] = useTransition();
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      if (q.trim().length < 2) return void setResults([]);
      void searchContacts(wsId, q).then((r) => !cancelled && setResults(r));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, wsId]);
  return (
    <div className="relative">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Add a contact: search name or phone…"
        className="w-72 rounded-md border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand"
        aria-label="Search contacts to add"
      />
      {results.length ? (
        <ul className="absolute z-10 mt-1 w-72 overflow-hidden rounded-md border border-border bg-surface shadow-lg">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50"
                onClick={() => {
                  setQ("");
                  setResults([]);
                  start(async () => {
                    const res = await addContactToPipeline(wsId, pipelineId, r.id);
                    onError(res.error ?? null);
                  });
                }}
              >
                {r.name || "Unknown"} <span className="text-xs text-muted">· {r.channel}{r.phone ? ` · ${r.phone}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function StageEditor(props: { wsId: string; pipelineId: number; name: string; stages: Stage[]; onDone: () => void }) {
  const [name, setName] = useState(props.name);
  const [stages, setStages] = useState(props.stages);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mx-6 mb-3 space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
      <input value={name} onChange={(e) => setName(e.target.value)} className="w-64 rounded-md border border-border px-3 py-1.5" aria-label="Pipeline name" />
      <ol className="space-y-2">
        {stages.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2">
            <span className="w-5 text-muted">{i + 1}.</span>
            <input
              value={s.name}
              onChange={(e) => setStages(stages.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))}
              className="w-56 rounded-md border border-border px-3 py-1.5"
              aria-label={`Stage ${i + 1} name`}
            />
            {stages.length > 1 ? (
              <button type="button" onClick={() => setStages(stages.filter((x) => x.id !== s.id))} className="text-xs text-red-600 hover:underline">
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setStages([...stages, { id: crypto.randomUUID().slice(0, 8), name: "New stage" }])}
          className="rounded-md border border-border px-3 py-1.5 hover:bg-gray-50"
        >
          + Stage
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveStages(props.wsId, props.pipelineId, name, stages);
              if (r.error) setError(r.error);
              else props.onDone();
            })
          }
          className="btn-shine rounded-full bg-brand px-3 py-1.5 font-medium text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save stages"}
        </button>
        <span className="text-xs text-muted">Contacts on a removed stage move to the first stage.</span>
        {error ? <span className="text-xs text-red-600">{error}</span> : null}
      </div>
    </div>
  );
}
