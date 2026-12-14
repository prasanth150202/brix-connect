"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { Button, Input } from "@/components/ui";
import { createWebhook, testWebhook } from "./actions";

export function WebhookForm({ wsId, events }: { wsId: string; events: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(createWebhook.bind(null, wsId), undefined);
  return (
    <div className="mt-4 border-t border-border pt-4">
      {state?.secret && !pending ? (
        <div className="mb-4 rounded-md bg-green-50 p-3 text-sm text-green-900">
          Webhook added. Its signing secret is shown only once; copy it now:
          <code className="mt-1 block break-all rounded bg-surface px-2 py-1 font-mono text-xs" data-testid="webhook-secret">
            {state.secret}
          </code>
        </div>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
        className="space-y-3"
      >
        <Input name="url" type="url" required placeholder="https://example.com/webhooks/brix" />
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {events.map((ev) => (
            <label key={ev.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="events" value={ev.id} className="accent-[var(--brand-primary)]" />
              {ev.label}
            </label>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Button disabled={pending}>{pending ? "Adding…" : "Add webhook"}</Button>
          {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
        </div>
      </form>
    </div>
  );
}

export function TestButton({ wsId, id }: { wsId: string; id: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {result ? <span className="text-xs text-muted">{result}</span> : null}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setResult(await testWebhook(wsId, id)))}
        className="text-xs text-link hover:underline"
      >
        {pending ? "Sending…" : "Send test"}
      </button>
    </span>
  );
}
