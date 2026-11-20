"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import { saveAiSettings, testAiReply } from "./actions";

type Provider = "anthropic" | "openai" | "gemini";
type Initial = { provider: Provider; model: string; instructions: string; knowledge: string; autoReply: boolean };

const PROVIDERS: { id: Provider; label: string; keyHelp: string; modelHelp: string }[] = [
  { id: "anthropic", label: "Claude (Anthropic)", keyHelp: "Create a key at console.anthropic.com → API keys.", modelHelp: "" },
  {
    id: "openai",
    label: "ChatGPT (OpenAI)",
    keyHelp: "Create a key at platform.openai.com → API keys.",
    modelHelp: "Enter the model ID from OpenAI's model list.",
  },
  {
    id: "gemini",
    label: "Gemini (Google)",
    keyHelp: "Create a key in Google AI Studio → Get API key.",
    modelHelp: "Enter the model ID from Google's Gemini model list.",
  },
];

export function AiForm({
  wsId,
  initial,
  claudeModels,
  keyHint,
  disabled,
}: {
  wsId: string;
  initial: Initial;
  claudeModels: { id: string; label: string }[];
  keyHint: string | null;
  disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveAiSettings.bind(null, wsId), undefined);
  const [provider, setProvider] = useState<Provider>(initial.provider);
  const meta = PROVIDERS.find((p) => p.id === provider)!;
  const providerChanged = provider !== initial.provider;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="space-y-4"
    >
      <fieldset disabled={disabled} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="AI provider">
            <Select name="provider" value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" hint={meta.modelHelp || undefined}>
            {provider === "anthropic" ? (
              <Select name="model" defaultValue={claudeModels.some((m) => m.id === initial.model) ? initial.model : claudeModels[0].id} key="claude">
                {claudeModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input name="model" key={provider} defaultValue={initial.provider === provider ? initial.model : ""} required />
            )}
          </Field>
        </div>
        <Field
          label="API key"
          hint={`${meta.keyHelp} Stored encrypted.${keyHint && !providerChanged ? " Leave blank to keep the saved key." : ""}`}
        >
          <Input
            name="apiKey"
            type="password"
            autoComplete="off"
            placeholder={keyHint && !providerChanged ? `Saved key ${keyHint}` : "Paste your API key"}
          />
        </Field>
        <Field label="Instructions" hint="Who the assistant is and how it should behave. e.g. “You are Priya from Acme Foods. Be warm and brief. Suggest the breakfast combo for quick-meal questions.”">
          <textarea
            name="instructions"
            defaultValue={initial.instructions}
            rows={4}
            maxLength={20000}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
          />
        </Field>
        <Field label="Business information" hint="Products, prices, opening hours, delivery areas, return policy, FAQs. The AI answers only from this.">
          <textarea
            name="knowledge"
            defaultValue={initial.knowledge}
            rows={10}
            maxLength={60000}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs outline-none focus:border-brand"
          />
        </Field>
        <Checkbox
          name="autoReply"
          defaultChecked={initial.autoReply}
          label="Auto-reply with AI"
          hint="Answer messages that no keyword or flow handled, before the fallback flow."
        />
      </fieldset>
      <div className="flex items-center gap-3">
        <Button disabled={disabled || pending}>{pending ? "Saving…" : "Save"}</Button>
        {state?.saved && !pending ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}

export function AiTester({ wsId }: { wsId: string }) {
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-4 space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          start(async () => {
            const r = await testAiReply(wsId, message);
            setResult(r.ok ? { ok: true, text: r.text } : { ok: false, text: r.error });
          });
        }}
      >
        <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Do you deliver to Chennai? How much is the health mix?" />
        <Button disabled={pending || !message.trim()}>{pending ? "Thinking…" : "Ask"}</Button>
      </form>
      {result ? (
        <div
          className={`whitespace-pre-wrap rounded-lg px-4 py-3 text-sm ${result.ok ? "bg-brand/5 text-foreground" : "bg-red-50 text-red-800"}`}
          data-testid="ai-test-result"
        >
          {result.text}
        </div>
      ) : null}
    </div>
  );
}
