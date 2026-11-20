"use client";

import { startTransition, useActionState, useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { createEntryPoint } from "./actions";

export function EntryPointForm({
  wsId,
  channels,
  flows,
}: {
  wsId: string;
  channels: { id: number; name: string; type: string }[];
  flows: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState(createEntryPoint.bind(null, wsId), undefined);
  const [channelId, setChannelId] = useState(channels[0].id);
  const isWhatsApp = channels.find((c) => c.id === channelId)?.type === "whatsapp";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        startTransition(() => {
          action(data);
          form.reset();
        });
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" hint="e.g. Instagram bio, Shop counter QR, Diwali ad">
          <Input name="name" required maxLength={80} />
        </Field>
        <Field label="Channel">
          <Select name="channelId" value={channelId} onChange={(e) => setChannelId(Number(e.target.value))}>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start this flow">
          <Select name="flowId" defaultValue={0}>
            <option value={0}>None (just tag)</option>
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tag contacts with" hint="Optional, e.g. from-instagram">
          <Input name="tag" maxLength={100} />
        </Field>
      </div>
      {isWhatsApp ? (
        <Field label="Pre-filled message" hint="What the customer's WhatsApp opens with. A short code is added so we know which link they used.">
          <Input name="prefill" maxLength={200} placeholder="Hi! I'd like to know more" />
        </Field>
      ) : null}
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Creating…" : "Create link"}</Button>
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      className="text-xs text-link hover:underline"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
