"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { countAudience, createBroadcast, type BroadcastDraft } from "../actions";

type Channel = { id: number; name: string; type: string };
type Template = { id: number; channelId: number; name: string; language: string; body: string; paramCount: number };

const splitTags = (s: string) =>
  s
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

export function BroadcastComposer(props: {
  wsId: string;
  channels: Channel[];
  tags: string[];
  fields: string[];
  flows: { id: number; name: string }[];
  templates: Template[];
}) {
  const [name, setName] = useState("");
  const [channelId, setChannelId] = useState(props.channels[0].id);
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [kind, setKind] = useState<"text" | "template" | "flow">("text");
  const [text, setText] = useState("");
  const [flowId, setFlowId] = useState(0);
  const [templateId, setTemplateId] = useState(0);
  const [variables, setVariables] = useState<string[]>([]);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const channel = props.channels.find((c) => c.id === channelId)!;
  const templates = props.templates.filter((t) => t.channelId === channelId);
  const template = templates.find((t) => t.id === templateId);

  // Live recipient count as the audience changes.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      void countAudience(props.wsId, channelId, splitTags(include), splitTags(exclude)).then((n) => {
        if (!cancelled) setCount(n);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [props.wsId, channelId, include, exclude]);

  function submit() {
    setError(null);
    const content: BroadcastDraft["content"] =
      kind === "text" ? { kind, text } : kind === "flow" ? { kind, flowId } : { kind, templateId, variables };
    const draft: BroadcastDraft = {
      name,
      channelId,
      includeTags: splitTags(include),
      excludeTags: splitTags(exclude),
      content,
      scheduledAt: when === "later" && at ? new Date(at).toISOString() : null,
    };
    if (when === "later" && !at) return setError("Pick a date and time.");
    start(async () => {
      const r = await createBroadcast(props.wsId, draft);
      if (r?.error) setError(r.error);
    });
  }

  const section = "space-y-4 rounded-xl border border-border bg-surface p-5";
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <datalist id="bc-tags">
        {props.tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <div className={section}>
        <Field label="Broadcast name" hint="Only you see this.">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder="e.g. Diwali offer" />
        </Field>
        <Field label="Channel">
          <Select
            value={channelId}
            onChange={(e) => {
              setChannelId(Number(e.target.value));
              setTemplateId(0);
              if (kind === "template") setKind("text");
            }}
          >
            {props.channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type})
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className={section}>
        <h2 className="font-semibold">Audience</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contacts with any of these tags" hint="Comma-separated. Leave empty for everyone on this channel.">
            <Input value={include} onChange={(e) => setInclude(e.target.value)} list="bc-tags" placeholder="e.g. lead, vip" />
          </Field>
          <Field label="But not contacts tagged" hint="Comma-separated.">
            <Input value={exclude} onChange={(e) => setExclude(e.target.value)} list="bc-tags" placeholder="e.g. customer" />
          </Field>
        </div>
        <p className="text-sm">
          <span className="font-semibold">{count ?? "…"}</span> subscribed contact{count === 1 ? "" : "s"} will receive this.
        </p>
      </div>

      <div className={section}>
        <h2 className="font-semibold">Message</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          {(["text", ...(channel.type === "whatsapp" ? ["template"] : []), "flow"] as const).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k as typeof kind)} className="accent-[var(--brand-primary)]" />
              {k === "text" ? "Text message" : k === "template" ? "WhatsApp template" : "Start a flow"}
            </label>
          ))}
        </div>

        {kind === "text" ? (
          <>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              maxLength={4096}
              placeholder="Hi {{name}}, …"
              className="w-full rounded-md border border-border px-3 py-2 text-sm outline-none focus:border-brand"
            />
            {channel.type === "whatsapp" ? (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                WhatsApp only delivers free-form text to contacts who messaged you in the last 24 hours. Others will show as failed;
                use a template to reach them.
              </p>
            ) : null}
          </>
        ) : null}

        {kind === "flow" ? (
          <Select value={flowId} onChange={(e) => setFlowId(Number(e.target.value))}>
            <option value={0}>Choose a published flow…</option>
            {props.flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        ) : null}

        {kind === "template" ? (
          templates.length ? (
            <>
              <Select
                value={templateId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setTemplateId(id);
                  setVariables(Array(templates.find((t) => t.id === id)?.paramCount ?? 0).fill("name"));
                }}
              >
                <option value={0}>Choose an approved template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.language})
                  </option>
                ))}
              </Select>
              {template ? (
                <>
                  <p className="whitespace-pre-wrap rounded-md bg-gray-50 px-3 py-2 text-sm">{template.body}</p>
                  {variables.map((v, i) => (
                    <Field key={i} label={`{{${i + 1}}} is filled with the contact's`}>
                      <Select value={v} onChange={(e) => setVariables(variables.map((x, j) => (j === i ? e.target.value : x)))}>
                        {props.fields.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ))}
                </>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">No approved templates yet. Sync them from the Broadcasts page.</p>
          )
        ) : null}
      </div>

      <div className={section}>
        <h2 className="font-semibold">When</h2>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" checked={when === "now"} onChange={() => setWhen("now")} className="accent-[var(--brand-primary)]" /> Send now
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={when === "later"} onChange={() => setWhen("later")} className="accent-[var(--brand-primary)]" /> Schedule
          </label>
          {when === "later" ? <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="w-auto" /> : null}
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <Button disabled={pending || !name.trim() || count === 0}>
        {pending ? "Saving…" : when === "now" ? `Send to ${count ?? "…"} contacts` : "Schedule broadcast"}
      </Button>
    </form>
  );
}
