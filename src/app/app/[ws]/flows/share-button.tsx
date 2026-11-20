"use client";

import { useState, useTransition } from "react";
import { shareFlow } from "../templates/actions";

export function ShareFlowButton({ wsId, flowId }: { wsId: string; flowId: number }) {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (msg) return <span className="mr-3 text-xs text-muted">{msg}</span>;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mr-3 text-link hover:underline">
        Share
      </button>
    );
  return (
    <span className="mr-3 inline-flex items-center gap-2">
      <input
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="What does it do?"
        maxLength={500}
        className="w-48 rounded-md border border-border px-2 py-1 text-xs"
        aria-label="Template description"
      />
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await shareFlow(wsId, flowId, description);
            setMsg(r.error ?? "Submitted for review");
          })
        }
        className="text-xs font-medium text-link hover:underline"
      >
        Submit
      </button>
    </span>
  );
}
