"use client";

import type { DragEvent } from "react";
import type { NodeType } from "@/lib/flows/types";
import { NODE_META } from "./nodes";

type Addable = Exclude<NodeType, "start">;

const ICONS: Record<Addable, string> = {
  message: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  input: "M12 17h.01M9.1 9a3 3 0 1 1 4.7 2.5c-1 .7-1.8 1.2-1.8 2.5M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0",
  condition: "M6 4v6a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v2M6 4h0M18 20h0M6 20V4",
  action: "M13 2L4 14h7l-1 8 9-12h-7z",
  delay: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  ai: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  template: "M21 12a8 8 0 0 1-11.8 7L3 21l2-5.6A8 8 0 1 1 21 12zM8 10h8M8 14h5",
  booking: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  products: "M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10",
  checkout: "M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
};

const GROUPS: { title: string; items: Addable[] }[] = [
  { title: "Talk to the customer", items: ["message", "template", "input", "ai"] },
  { title: "Decide and act", items: ["condition", "action", "delay"] },
  { title: "Book and sell", items: ["booking", "products", "checkout"] },
];

export const DRAG_TYPE = "application/x-brix-step";

/** The "Add a step" panel: click a tile to drop the step in the middle of the canvas, or drag it where you want it. */
export function Palette({ onAdd, hidden }: { onAdd: (t: Addable) => void; hidden: Addable[] }) {
  const onDragStart = (e: DragEvent, t: Addable) => {
    e.dataTransfer.setData(DRAG_TYPE, t);
    e.dataTransfer.effectAllowed = "move";
  };
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <h2 className="text-base font-semibold tracking-tight">Add a step</h2>
      <p className="mt-1 text-xs text-muted">Click a step, or drag it onto the canvas.</p>
      {GROUPS.map((g) => {
        const items = g.items.filter((t) => !hidden.includes(t));
        if (!items.length) return null;
        return (
          <section key={g.title} className="mt-5">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{g.title}</h3>
            <div className="grid grid-cols-2 gap-2">
              {items.map((t) => (
                <button
                  key={t}
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, t)}
                  onClick={() => onAdd(t)}
                  title={NODE_META[t].hint}
                  className="group flex cursor-grab flex-col items-center gap-2 rounded-2xl border border-border bg-field px-2 py-3 text-center text-xs font-medium transition hover:border-gray-300 hover:bg-gray-100 active:cursor-grabbing"
                >
                  <span className="grid size-11 place-items-center rounded-xl text-white shadow-sm transition group-hover:scale-105" style={{ background: NODE_META[t].color }}>
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={ICONS[t]} />
                    </svg>
                  </span>
                  {NODE_META[t].label}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
