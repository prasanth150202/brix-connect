"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select } from "@/components/ui";
import { LIMITS, normalizeVariables, validateTemplateSpec, variableCount, type TemplateSpec } from "@/lib/wa-template-spec";
import { editAction, submitAction } from "./actions";

const LANGUAGES: [string, string][] = [
  ["en_US", "English (US)"],
  ["en", "English"],
  ["en_GB", "English (UK)"],
  ["hi", "Hindi"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["kn", "Kannada"],
  ["ml", "Malayalam"],
  ["mr", "Marathi"],
  ["gu", "Gujarati"],
  ["bn", "Bengali"],
  ["pa", "Punjabi"],
  ["ur", "Urdu"],
  ["es", "Spanish"],
  ["pt_BR", "Portuguese (Brazil)"],
  ["fr", "French"],
  ["de", "German"],
  ["ar", "Arabic"],
  ["id", "Indonesian"],
];

type Btn = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; url: string; example: string; phone: string };
const newBtn = (type: Btn["type"]): Btn => ({ type, text: "", url: "", example: "", phone: "" });
const BTN_LABEL: Record<Btn["type"], string> = { QUICK_REPLY: "Quick reply", URL: "Link", PHONE_NUMBER: "Call" };

export function TemplateForm(props: {
  wsId: string;
  channels: { id: number; name: string }[];
  /** Present when editing: name, language and category are fixed. */
  edit?: { templateId: number; spec: TemplateSpec; unsupported: string[]; status: string };
}) {
  const router = useRouter();
  const init = props.edit?.spec;
  const [channelId, setChannelId] = useState(props.channels[0]?.id ?? 0);
  const [name, setName] = useState(init?.name ?? "");
  const [language, setLanguage] = useState(init?.language ?? "en_US");
  const [category, setCategory] = useState<TemplateSpec["category"]>(init?.category ?? "UTILITY");
  const [headerText, setHeaderText] = useState(init?.header?.text ?? "");
  const [headerExample, setHeaderExample] = useState(init?.header?.example ?? "");
  const [body, setBody] = useState(init?.body ?? "");
  const [examples, setExamples] = useState<string[]>(init?.bodyExamples ?? []);
  const [footer, setFooter] = useState(init?.footer ?? "");
  const [buttons, setButtons] = useState<Btn[]>(
    (init?.buttons ?? []).map((b) => ({
      ...newBtn(b.type),
      text: b.text,
      ...(b.type === "URL" ? { url: b.url, example: b.example ?? "" } : {}),
      ...(b.type === "PHONE_NUMBER" ? { phone: b.phone } : {}),
    })),
  );
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const n = variableCount(body);
  const spec: TemplateSpec = useMemo(
    () => ({
      name,
      language,
      category,
      header: headerText.trim() ? { text: headerText, example: headerExample } : undefined,
      body,
      bodyExamples: Array.from({ length: n }, (_, i) => examples[i] ?? ""),
      footer: footer.trim() ? footer : undefined,
      buttons: buttons.map((b) =>
        b.type === "QUICK_REPLY" ? { type: b.type, text: b.text } : b.type === "URL" ? { type: b.type, text: b.text, url: b.url, example: b.example } : { type: b.type, text: b.text, phone: b.phone },
      ),
    }),
    [name, language, category, headerText, headerExample, body, n, examples, footer, buttons],
  );
  const problems = validateTemplateSpec(spec);
  const locked = !!props.edit;
  const blocked = (props.edit?.unsupported.length ?? 0) > 0;

  function submit() {
    setTried(true);
    setError(null);
    if (problems.length || blocked) return;
    start(async () => {
      const r = props.edit ? await editAction(props.wsId, props.edit.templateId, spec) : await submitAction(props.wsId, channelId, spec);
      if (!r.ok) return setError(r.error);
      router.push(`/app/${props.wsId}/whatsapp-templates?done=${props.edit ? "edited" : "submitted"}`);
      router.refresh();
    });
  }

  const setExample = (i: number, value: string) =>
    setExamples((xs) => Array.from({ length: Math.max(xs.length, i + 1) }, (_, j) => (j === i ? value : (xs[j] ?? ""))));
  const setBtn = (i: number, patch: Partial<Btn>) => setButtons((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const count = (t: Btn["type"]) => buttons.filter((b) => b.type === t).length;
  const canAdd = (t: Btn["type"]) =>
    buttons.length < LIMITS.buttons && (t === "QUICK_REPLY" ? count(t) < LIMITS.quickReplies : t === "URL" ? count(t) < LIMITS.urlButtons : count(t) < LIMITS.phoneButtons);

  const section = "space-y-4 rounded-xl border border-border bg-surface p-5";
  const fill = (text: string, samples: string[]) => normalizeVariables(text).replace(/\{\{(\d+)\}\}/g, (m, d: string) => samples[Number(d) - 1]?.trim() || m);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {blocked ? (
          <p role="alert" className="rounded-xl border border-border bg-surface p-4 text-sm">
            This template has parts this form can&apos;t edit yet ({props.edit!.unsupported.join(", ")}). Editing it here would remove them, so change it in WhatsApp Manager instead.
          </p>
        ) : null}

        <div className={section}>
          {!locked ? (
            <Field label="WhatsApp number">
              <Select value={channelId} onChange={(e) => setChannelId(Number(e.target.value))}>
                {props.channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" hint="Lowercase letters, numbers and underscores, e.g. order_update.">
              <Input
                value={name}
                disabled={locked}
                maxLength={100}
                onChange={(e) => setName(e.target.value.toLowerCase().replace(/[\s-]+/g, "_"))}
                placeholder="order_update"
                autoCapitalize="off"
                spellCheck={false}
              />
            </Field>
            <Field label="Language" hint={locked ? "Fixed once created." : undefined}>
              <Select value={language} disabled={locked} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
                {!LANGUAGES.some(([c]) => c === language) ? <option value={language}>{language}</option> : null}
              </Select>
            </Field>
          </div>
          <fieldset className="space-y-2" disabled={locked}>
            <legend className="text-sm font-medium">Category</legend>
            {(
              [
                ["UTILITY", "Utility", "Order updates, receipts, appointment reminders: messages the customer expects."],
                ["MARKETING", "Marketing", "Offers, promotions and announcements."],
              ] as const
            ).map(([v, label, hint]) => (
              <label key={v} className="flex items-start gap-2 text-sm">
                <input type="radio" name="category" className="mt-1" checked={category === v} onChange={() => setCategory(v)} />
                <span>
                  <span className="font-medium">{label}</span> <span className="text-muted">{hint}</span>
                </span>
              </label>
            ))}
            <p className="text-xs text-muted">{locked ? "The category can't be changed after the template is created. " : ""}Meta checks the content. If a Utility template reads like an offer, Meta may approve it as Marketing instead.</p>
          </fieldset>
        </div>

        <div className={section}>
          <h2 className="font-semibold">Content</h2>
          <Field label="Header (optional)" hint="Short text above the message. One variable allowed, written {{1}}.">
            <Input value={headerText} onChange={(e) => setHeaderText(e.target.value)} maxLength={LIMITS.header + 20} placeholder="Your order is on the way" />
          </Field>
          {/\{\{\s*1\s*\}\}/.test(headerText) ? (
            <Field label="Header example" hint="A sample value for {{1}}. Meta requires it.">
              <Input value={headerExample} onChange={(e) => setHeaderExample(e.target.value)} maxLength={200} />
            </Field>
          ) : null}

          <Field label="Message" hint={`Use {{1}}, {{2}}… for parts that change per person. Up to ${LIMITS.body} characters.`}>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={6}
              className="w-full rounded-xl border border-border bg-field px-3.5 py-2.5 text-sm outline-none transition placeholder:text-gray-400 focus:border-brand focus:ring-4 focus:ring-brand/10"
              placeholder="Hi {{1}}, your order {{2}} has shipped."
            />
          </Field>
          <div className="flex items-center justify-between text-xs text-muted">
            <button type="button" className="text-link hover:underline" onClick={() => setBody((b) => `${b}${b && !/\s$/.test(b) ? " " : ""}{{${variableCount(b) + 1}}}`)}>
              + Add variable
            </button>
            <span>
              {body.length} / {LIMITS.body}
            </span>
          </div>
          {n > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">Examples</p>
              <p className="text-xs text-muted">Meta requires a sample for each variable so its reviewers see a realistic message.</p>
              {Array.from({ length: n }, (_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 font-mono text-xs text-muted">{`{{${i + 1}}}`}</span>
                  <Input
                    aria-label={`Example for variable ${i + 1}`}
                    value={examples[i] ?? ""}
                    maxLength={200}
                    onChange={(e) => setExample(i, e.target.value)}
                  />
                </div>
              ))}
            </div>
          ) : null}

          <Field label="Footer (optional)" hint="Small grey text under the message, no variables.">
            <Input value={footer} onChange={(e) => setFooter(e.target.value)} maxLength={LIMITS.footer + 20} placeholder="Reply STOP to opt out" />
          </Field>
        </div>

        <div className={section}>
          <h2 className="font-semibold">Buttons (optional)</h2>
          {buttons.map((b, i) => (
            <div key={i} className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{BTN_LABEL[b.type]}</span>
                <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setButtons((bs) => bs.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
              <Input aria-label="Button text" value={b.text} maxLength={LIMITS.buttonText + 10} onChange={(e) => setBtn(i, { text: e.target.value })} placeholder="Button text" />
              {b.type === "URL" ? (
                <>
                  <Input aria-label="Link" value={b.url} maxLength={LIMITS.url} onChange={(e) => setBtn(i, { url: e.target.value })} placeholder="https://example.com/track/{{1}}" />
                  {/\{\{\s*1\s*\}\}/.test(b.url) ? (
                    <Input aria-label="Link example" value={b.example} onChange={(e) => setBtn(i, { example: e.target.value })} placeholder="Example value for {{1}}, e.g. A-1042" />
                  ) : null}
                </>
              ) : null}
              {b.type === "PHONE_NUMBER" ? <Input aria-label="Phone number" value={b.phone} onChange={(e) => setBtn(i, { phone: e.target.value })} placeholder="+919876543210" inputMode="tel" /> : null}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {(["QUICK_REPLY", "URL", "PHONE_NUMBER"] as const).map((t) => (
              <button
                key={t}
                type="button"
                disabled={!canAdd(t)}
                onClick={() => setButtons((bs) => [...bs, newBtn(t)])}
                className="rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-gray-50 disabled:opacity-40"
              >
                + {BTN_LABEL[t]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">Quick replies are shown after link and call buttons: Meta requires them grouped together.</p>
        </div>

        {tried && problems.length ? (
          <ul role="alert" className="list-disc space-y-1 rounded-xl border border-red-200 bg-red-50 p-4 pl-8 text-sm text-red-700">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <Button disabled={pending || blocked || (!locked && !props.channels.length)}>{pending ? "Sending to Meta…" : locked ? "Save and resubmit" : "Submit for review"}</Button>
          <span className="text-xs text-muted">Meta reviews it. You can use it once it&apos;s approved.</span>
        </div>
      </form>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <p className="mb-2 text-sm font-medium">Preview</p>
        <div className="rounded-2xl bg-[#e7ddd3] p-4">
          <div className="max-w-full rounded-lg rounded-tl-none bg-white p-3 text-sm text-[#111b21] shadow-sm">
            {headerText.trim() ? <p className="mb-1 font-semibold">{fill(headerText, [headerExample])}</p> : null}
            <p className="whitespace-pre-wrap break-words">{body.trim() ? fill(body, examples) : <span className="text-[#8696a0]">Your message appears here.</span>}</p>
            {footer.trim() ? <p className="mt-2 text-xs text-[#667781]">{footer}</p> : null}
          </div>
          {buttons.map((b, i) => (
            <div key={i} className="mt-1 rounded-lg bg-white py-2 text-center text-sm font-medium text-[#027eb5] shadow-sm">
              {b.type === "URL" ? "↗ " : b.type === "PHONE_NUMBER" ? "✆ " : "↩ "}
              {b.text || "Button"}
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
