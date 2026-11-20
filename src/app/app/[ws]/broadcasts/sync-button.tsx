"use client";

import { useState, useTransition } from "react";
import { syncTemplates } from "./actions";

export function SyncTemplatesButton({ wsId, channelId }: { wsId: string; channelId: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-3">
      {msg ? <span className="text-xs text-muted">{msg}</span> : null}
      <button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await syncTemplates(wsId, channelId);
            setMsg(r.error ?? `Synced ${r.count} template${r.count === 1 ? "" : "s"}`);
          })
        }
        className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-gray-50 disabled:opacity-50"
      >
        {pending ? "Syncing…" : "Sync templates"}
      </button>
    </span>
  );
}
