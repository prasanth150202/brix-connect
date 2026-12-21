"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAction, syncAction } from "./actions";

export function SyncButton({ wsId, channelId }: { wsId: string; channelId: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  return (
    <span className="flex items-center gap-3">
      {msg ? (
        <span role="status" className={"text-xs " + (msg.bad ? "text-red-600" : "text-muted")}>
          {msg.text}
        </span>
      ) : null}
      <button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await syncAction(wsId, channelId);
            setMsg(r.ok ? { text: r.message, bad: false } : { text: r.error, bad: true });
            if (r.ok) router.refresh();
          })
        }
        className="rounded-full border border-border px-3.5 py-1.5 text-xs font-medium hover:bg-gray-50 disabled:opacity-50"
      >
        {pending ? "Syncing…" : "Sync from Meta"}
      </button>
    </span>
  );
}

export function DeleteButton({ wsId, templateId, name, language }: { wsId: string; templateId: number; name: string; language: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      {error ? (
        <span role="alert" className="max-w-56 text-xs text-red-600">
          {error}
        </span>
      ) : null}
      <button
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Delete "${name}" (${language}) at Meta? Approved templates can't reuse the same name for 30 days. This can't be undone.`)) return;
          setError(null);
          start(async () => {
            const r = await deleteAction(wsId, templateId);
            if (r.ok) router.refresh();
            else setError(r.error);
          });
        }}
        className="text-red-600 hover:underline disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
    </span>
  );
}
