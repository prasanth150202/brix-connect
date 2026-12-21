"use client";

import type { ReactNode } from "react";
import { BUILTIN_FIELDS, MAX_BUTTONS, type ConditionRule, type FlowAction, type FlowNode } from "@/lib/flows/types";
import { NODE_META } from "./nodes";

const input = "w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-sm outline-none focus:border-gray-500 disabled:bg-gray-50";
const smallBtn = "rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-40";
const removeBtn = "text-xs text-red-600 hover:underline";
export const newId = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;

export type TemplateRef = {
  name: string;
  language: string;
  body: string;
  /** Approved on at least one of the account's WhatsApp numbers. */
  approved: boolean;
  bodyCount: number;
  headerVariable: boolean;
  urlButtons: number;
  unsupported: string[];
};

/** Things in this account that actions can point to. */
export type Refs = {
  sequences: { id: number; name: string }[];
  flows: { id: number; name: string }[];
  pipelines: { id: number; name: string; stages: { id: string; name: string }[] }[];
  calendars: { id: number; name: string }[];
  /** WhatsApp templates on this account's numbers, one entry per name and language. */
  templates?: TemplateRef[];
  /** Present only when the plan includes the store: unlocks the product and order steps. */
  store?: { categories: { id: number; name: string }[] };
};

function Label({ text, children, hint }: { text: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-gray-700">{text}</span>
      {children}
      {hint ? <span className="block text-[11px] text-gray-500">{hint}</span> : null}
    </label>
  );
}

const BLOCK_LABEL = { text: "Text", image: "Image", video: "Video", document: "Document", audio: "Audio" } as const;
const BLOCK_URL_HINT = { image: "https://…/photo.jpg", video: "https://…/clip.mp4", document: "https://…/brochure.pdf", audio: "https://…/voice.mp3" } as const;

const CHANNELS = ["webchat", "whatsapp", "messenger", "instagram", "telegram", "sms", "viber", "email"];

export function NodePanel(props: {
  node: FlowNode;
  readOnly: boolean;
  tagSuggestions: string[];
  fieldSuggestions: string[];
  refs: Refs;
  onChange: (data: FlowNode["data"]) => void;
  onDelete: () => void;
}) {
  const { node, readOnly } = props;
  const meta = NODE_META[node.type];
  const fieldOptions = [...new Set([...BUILTIN_FIELDS, ...props.fieldSuggestions])];

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-gray-200 bg-surface">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <div>
          <p className="text-sm font-semibold" style={{ color: meta.color }}>
            {meta.label}
          </p>
          <p className="text-xs text-gray-500">{meta.hint}</p>
        </div>
        {node.type !== "start" && !readOnly ? (
          <button onClick={props.onDelete} className={removeBtn}>
            Delete
          </button>
        ) : null}
      </div>
      <SuggestionLists tags={props.tagSuggestions} fields={fieldOptions} />
      <fieldset disabled={readOnly} className="flex-1 space-y-4 overflow-y-auto p-4">
        {node.type === "start" ? <StartFields node={node} onChange={props.onChange} /> : null}
        {node.type === "message" ? <MessageFields node={node} onChange={props.onChange} /> : null}
        {node.type === "input" ? <InputFields node={node} onChange={props.onChange} /> : null}
        {node.type === "condition" ? <ConditionFields node={node} onChange={props.onChange} /> : null}
        {node.type === "action" ? <ActionFields node={node} refs={props.refs} onChange={props.onChange} /> : null}
        {node.type === "delay" ? <DelayFields node={node} onChange={props.onChange} /> : null}
        {node.type === "ai" ? <AiFields node={node} onChange={props.onChange} /> : null}
        {node.type === "template" ? <TemplateFields node={node} templates={props.refs.templates ?? []} onChange={props.onChange} /> : null}
        {node.type === "booking" ? <BookingFields node={node} calendars={props.refs.calendars} onChange={props.onChange} /> : null}
        {node.type === "products" ? <ProductsFields node={node} categories={props.refs.store?.categories ?? []} onChange={props.onChange} /> : null}
        {node.type === "checkout" ? <CheckoutFields node={node} onChange={props.onChange} /> : null}
      </fieldset>
    </aside>
  );
}

type Of<T extends FlowNode["type"]> = Extract<FlowNode, { type: T }>;

/** Autocomplete lists used by tag and field inputs. Render once per page. */
export function SuggestionLists({ tags, fields }: { tags: string[]; fields: string[] }) {
  const all = [...new Set([...BUILTIN_FIELDS, ...fields])];
  return (
    <>
      <datalist id="field-options">
        {all.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <datalist id="tag-options">
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </>
  );
}

const fake = <T extends FlowNode["type"]>(type: T, data: Of<T>["data"]) => ({ id: "x", type, position: { x: 0, y: 0 }, data }) as Of<T>;

/** Condition list editor for use outside the flow builder (e.g. Triggers & actions). */
export function ConditionsEditor({ value, onChange }: { value: Of<"condition">["data"]; onChange: (v: Of<"condition">["data"]) => void }) {
  return <ConditionFields node={fake("condition", value)} onChange={onChange} />;
}

/** Action list editor for use outside the flow builder. */
export function ActionsEditor({ value, refs, onChange }: { value: FlowAction[]; refs: Refs; onChange: (v: FlowAction[]) => void }) {
  return <ActionFields node={fake("action", { actions: value })} refs={refs} onChange={(d) => onChange(d.actions)} />;
}

function StartFields({ node, onChange }: { node: Of<"start">; onChange: (d: Of<"start">["data"]) => void }) {
  const d = node.data;
  return (
    <>
      <Label text="Trigger keywords" hint="One per line. When a message matches, this flow starts.">
        <textarea
          className={input}
          rows={4}
          defaultValue={d.keywords.join("\n")}
          onChange={(e) =>
            onChange({
              ...d,
              keywords: e.target.value
                .split(/[\n,]/)
                .map((k) => k.trim())
                .filter(Boolean)
                .slice(0, 50),
            })
          }
        />
      </Label>
      <Label text="Match">
        <select className={input} value={d.match} onChange={(e) => onChange({ ...d, match: e.target.value as typeof d.match })}>
          <option value="exact">Message is exactly the keyword</option>
          <option value="contains">Message contains the keyword</option>
          <option value="starts_with">Message starts with the keyword</option>
        </select>
      </Label>
    </>
  );
}

function MessageFields({ node, onChange }: { node: Of<"message">; onChange: (d: Of<"message">["data"]) => void }) {
  const d = node.data;
  const setBlock = (i: number, b: (typeof d.blocks)[number]) => onChange({ ...d, blocks: d.blocks.map((x, j) => (j === i ? b : x)) });
  const move = (i: number, dir: -1 | 1) => {
    const blocks = [...d.blocks];
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    onChange({ ...d, blocks });
  };
  return (
    <>
      <p className="text-[11px] text-gray-500">
        Use <code>{"{{name}}"}</code> or <code>{"{{your field}}"}</code> to personalise text.
      </p>
      {d.blocks.map((b, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-gray-200 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-gray-700">{BLOCK_LABEL[b.type]}</span>
            <span className="flex gap-2">
              <button type="button" className="text-gray-500 hover:text-gray-900" onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </button>
              <button type="button" className="text-gray-500 hover:text-gray-900" onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </button>
              <button type="button" className={removeBtn} onClick={() => onChange({ ...d, blocks: d.blocks.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </span>
          </div>
          {b.type === "text" ? (
            <textarea className={input} rows={4} maxLength={4096} value={b.text} onChange={(e) => setBlock(i, { ...b, text: e.target.value })} />
          ) : (
            <>
              <input className={input} placeholder={BLOCK_URL_HINT[b.type]} value={b.url} onChange={(e) => setBlock(i, { ...b, url: e.target.value })} />
              {b.type !== "audio" ? (
                <input className={input} placeholder="Caption (optional)" value={b.caption ?? ""} onChange={(e) => setBlock(i, { ...b, caption: e.target.value })} />
              ) : null}
            </>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {(["text", "image", "video", "document", "audio"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className={smallBtn}
            disabled={d.blocks.length >= 10}
            onClick={() => onChange({ ...d, blocks: [...d.blocks, type === "text" ? { type, text: "" } : { type, url: "" }] })}
          >
            + {BLOCK_LABEL[type]}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-gray-500">Media is sent from its https link. On channels that can&apos;t show a type, the contact gets the link.</p>

      <div className="space-y-2 border-t border-gray-200 pt-4">
        <p className="text-xs font-medium text-gray-700">Buttons</p>
        <p className="text-[11px] text-gray-500">Up to 10 (20 characters each). 1–3 show as buttons; 4 or more as a list the contact opens (WhatsApp) or quick replies. The flow waits for a tap; connect each to its next step.</p>
        {d.buttons.map((b, i) => (
          <div key={b.id} className="flex gap-2">
            <input
              className={input}
              maxLength={20}
              value={b.title}
              onChange={(e) => onChange({ ...d, buttons: d.buttons.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
            />
            <button type="button" className={removeBtn} onClick={() => onChange({ ...d, buttons: d.buttons.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={smallBtn}
          disabled={d.buttons.length >= MAX_BUTTONS}
          onClick={() => onChange({ ...d, buttons: [...d.buttons, { id: newId("b"), title: `Option ${d.buttons.length + 1}` }] })}
        >
          + Button
        </button>
      </div>
    </>
  );
}

function InputFields({ node, onChange }: { node: Of<"input">; onChange: (d: Of<"input">["data"]) => void }) {
  const d = node.data;
  return (
    <>
      <Label text="Question">
        <textarea className={input} rows={3} value={d.prompt} onChange={(e) => onChange({ ...d, prompt: e.target.value })} />
      </Label>
      <Label text="Save answer to" hint="name, email, phone, or any custom field name (created automatically).">
        <input className={input} list="field-options" value={d.saveTo} onChange={(e) => onChange({ ...d, saveTo: e.target.value })} />
      </Label>
      <Label text="Expect">
        <select className={input} value={d.validation} onChange={(e) => onChange({ ...d, validation: e.target.value as typeof d.validation })}>
          <option value="text">Any text</option>
          <option value="email">Email address</option>
          <option value="phone">Phone number</option>
          <option value="number">Number</option>
        </select>
      </Label>
      <Label text="If the answer is invalid, reply" hint="Asked up to 3 times, then the flow stops.">
        <textarea className={input} rows={2} value={d.retryText} onChange={(e) => onChange({ ...d, retryText: e.target.value })} />
      </Label>
    </>
  );
}

function ConditionFields({ node, onChange }: { node: Of<"condition">; onChange: (d: Of<"condition">["data"]) => void }) {
  const d = node.data;
  const setRule = (i: number, r: ConditionRule) => onChange({ ...d, rules: d.rules.map((x, j) => (j === i ? r : x)) });
  return (
    <>
      <Label text="Go to “Matches” when">
        <select className={input} value={d.match} onChange={(e) => onChange({ ...d, match: e.target.value as "all" | "any" })}>
          <option value="all">all rules are true</option>
          <option value="any">any rule is true</option>
        </select>
      </Label>
      {d.rules.map((r, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-gray-200 p-3">
          <div className="flex items-center justify-between">
            <select
              className={input + " w-auto"}
              value={r.subject}
              onChange={(e) => {
                const s = e.target.value as ConditionRule["subject"];
                setRule(
                  i,
                  s === "tag"
                    ? { subject: "tag", op: "has", value: "" }
                    : s === "channel"
                      ? { subject: "channel", op: "eq", value: "webchat" }
                      : { subject: "field", field: "", op: "eq", value: "" },
                );
              }}
            >
              <option value="tag">Tag</option>
              <option value="field">Field</option>
              <option value="channel">Channel</option>
            </select>
            <button type="button" className={removeBtn} onClick={() => onChange({ ...d, rules: d.rules.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
          {r.subject === "tag" ? (
            <>
              <select className={input} value={r.op} onChange={(e) => setRule(i, { ...r, op: e.target.value as typeof r.op })}>
                <option value="has">Contact has tag</option>
                <option value="not_has">Contact doesn&apos;t have tag</option>
              </select>
              <input className={input} list="tag-options" placeholder="Tag name" value={r.value} onChange={(e) => setRule(i, { ...r, value: e.target.value })} />
            </>
          ) : null}
          {r.subject === "field" ? (
            <>
              <input className={input} list="field-options" placeholder="Field name" value={r.field} onChange={(e) => setRule(i, { ...r, field: e.target.value })} />
              <select className={input} value={r.op} onChange={(e) => setRule(i, { ...r, op: e.target.value as typeof r.op })}>
                <option value="eq">equals</option>
                <option value="neq">does not equal</option>
                <option value="contains">contains</option>
                <option value="gt">is greater than</option>
                <option value="lt">is less than</option>
                <option value="is_set">has any value</option>
                <option value="not_set">is empty</option>
              </select>
              {r.op !== "is_set" && r.op !== "not_set" ? (
                <input className={input} placeholder="Value" value={r.value} onChange={(e) => setRule(i, { ...r, value: e.target.value })} />
              ) : null}
            </>
          ) : null}
          {r.subject === "channel" ? (
            <>
              <select className={input} value={r.op} onChange={(e) => setRule(i, { ...r, op: e.target.value as typeof r.op })}>
                <option value="eq">is</option>
                <option value="neq">is not</option>
              </select>
              <select className={input} value={r.value} onChange={(e) => setRule(i, { ...r, value: e.target.value })}>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </>
          ) : null}
        </div>
      ))}
      <button type="button" className={smallBtn} onClick={() => onChange({ ...d, rules: [...d.rules, { subject: "tag", op: "has", value: "" }] })}>
        + Rule
      </button>
    </>
  );
}

function DelayFields({ node, onChange }: { node: Of<"delay">; onChange: (d: Of<"delay">["data"]) => void }) {
  const d = node.data;
  return (
    <>
      <div className="flex gap-2">
        <Label text="Wait">
          <input
            className={input}
            type="number"
            min={1}
            max={10000}
            value={d.amount}
            onChange={(e) => onChange({ ...d, amount: Math.max(1, Math.min(10000, Math.round(Number(e.target.value) || 1))) })}
          />
        </Label>
        <Label text="Unit">
          <select className={input} value={d.unit} onChange={(e) => onChange({ ...d, unit: e.target.value as typeof d.unit })}>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
          </select>
        </Label>
      </div>
      <p className="text-[11px] text-gray-500">
        The flow continues after this time. It&apos;s skipped if an agent takes over the chat or the flow is republished meanwhile.
        On WhatsApp, messages more than 24 hours after the contact&apos;s last message need a template.
      </p>
    </>
  );
}

function TemplateFields({
  node,
  templates,
  onChange,
}: {
  node: Of<"template">;
  templates: TemplateRef[];
  onChange: (d: Of<"template">["data"]) => void;
}) {
  const d = node.data;
  const chosen = templates.find((t) => t.name === d.name && t.language === d.language);
  const approved = templates.filter((t) => t.approved);
  const pick = (key: string) => {
    const t = approved.find((x) => `${x.name}|${x.language}` === key);
    if (!t) return onChange({ ...d, name: "", language: "", params: [], header: "", buttonParams: [] });
    const fit = (xs: string[], n: number) => Array.from({ length: n }, (_, i) => xs[i] ?? "");
    onChange({ ...d, name: t.name, language: t.language, params: fit(d.params, t.bodyCount), header: t.headerVariable ? d.header : "", buttonParams: fit(d.buttonParams, t.urlButtons) });
  };
  const set = (xs: string[], i: number, v: string) => xs.map((x, j) => (j === i ? v : x));
  const valueHint = "Type text, or use a contact field like {{name}}. Empty values are sent as “-”.";
  return (
    <>
      {approved.length === 0 && !d.name ? (
        <p className="text-[11px] text-gray-500">No approved templates yet. Create one in WhatsApp templates and wait for Meta to approve it.</p>
      ) : (
        <Label text="Template" hint="Only approved templates are listed. It's sent from the contact's own WhatsApp number.">
          <select className={input} value={d.name ? `${d.name}|${d.language}` : ""} onChange={(e) => pick(e.target.value)}>
            <option value="">Choose a template…</option>
            {d.name && !approved.some((t) => t.name === d.name && t.language === d.language) ? (
              <option value={`${d.name}|${d.language}`}>
                {d.name} ({d.language}) — not available
              </option>
            ) : null}
            {approved.map((t) => (
              <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                {t.name} ({t.language})
              </option>
            ))}
          </select>
        </Label>
      )}
      {d.name && !chosen?.approved ? (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
          This template isn&apos;t approved on any of your WhatsApp numbers, so this step will take the &ldquo;Not sent&rdquo; path.
        </p>
      ) : null}
      {chosen?.unsupported.length ? (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
          This template has parts that can&apos;t be sent from a flow yet ({chosen.unsupported.join(", ")}).
        </p>
      ) : null}
      {chosen ? (
        <>
          <p className="whitespace-pre-wrap rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-700">{chosen.body}</p>
          {chosen.headerVariable ? (
            <Label text="Header value" hint={valueHint}>
              <input className={input} value={d.header} onChange={(e) => onChange({ ...d, header: e.target.value })} />
            </Label>
          ) : null}
          {Array.from({ length: chosen.bodyCount }, (_, i) => (
            <Label key={i} text={`Value for {{${i + 1}}}`} hint={i === 0 ? valueHint : undefined}>
              <input className={input} value={d.params[i] ?? ""} onChange={(e) => onChange({ ...d, params: set(Array.from({ length: chosen.bodyCount }, (_, j) => d.params[j] ?? ""), i, e.target.value) })} placeholder="{{name}}" />
            </Label>
          ))}
          {Array.from({ length: chosen.urlButtons }, (_, i) => (
            <Label key={i} text={`Link button ${i + 1}: value for {{1}}`} hint="Added to the end of the button's link.">
              <input className={input} value={d.buttonParams[i] ?? ""} onChange={(e) => onChange({ ...d, buttonParams: set(Array.from({ length: chosen.urlButtons }, (_, j) => d.buttonParams[j] ?? ""), i, e.target.value) })} />
            </Label>
          ))}
        </>
      ) : null}
      <p className="text-[11px] text-gray-500">
        Connect the two outputs: &ldquo;Sent&rdquo; continues the flow, &ldquo;Not sent&rdquo; runs when the contact isn&apos;t on WhatsApp or the template can&apos;t be sent. Replies to a template&apos;s buttons aren&apos;t routed by this step.
      </p>
    </>
  );
}

function BookingFields({
  node,
  calendars,
  onChange,
}: {
  node: Of<"booking">;
  calendars: { id: number; name: string }[];
  onChange: (d: Of<"booking">["data"]) => void;
}) {
  const d = node.data;
  return (
    <>
      <Label text="Calendar">
        {calendars.length ? (
          <select className={input} value={d.calendarId} onChange={(e) => onChange({ ...d, calendarId: Number(e.target.value) })}>
            <option value={0}>Choose a calendar…</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-[11px] text-gray-500">Create a calendar in Tools → Appointment booking first.</p>
        )}
      </Label>
      <Label text="Message" hint="A personal booking link is added below this text. It's valid for 7 days.">
        <textarea className={input} rows={3} value={d.text} onChange={(e) => onChange({ ...d, text: e.target.value })} />
      </Label>
    </>
  );
}

function ProductsFields({
  node,
  categories,
  onChange,
}: {
  node: Of<"products">;
  categories: { id: number; name: string }[];
  onChange: (d: Of<"products">["data"]) => void;
}) {
  const d = node.data;
  return (
    <>
      <Label text="Message before the products" hint="Leave empty to send only the cards. Shows up to 10 products that are on sale and in stock.">
        <textarea className={input} rows={2} value={d.text} onChange={(e) => onChange({ ...d, text: e.target.value })} />
      </Label>
      <Label text="Which products">
        <select className={input} value={d.categoryId} onChange={(e) => onChange({ ...d, categoryId: Number(e.target.value) })}>
          <option value={0}>Everything</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Label>
      <p className="text-[11px] text-gray-500">
        Each card has an “Add to cart” button. Cart buttons work on their own: you don&apos;t need to connect them to anything.
      </p>
    </>
  );
}

function CheckoutFields({ node, onChange }: { node: Of<"checkout">; onChange: (d: Of<"checkout">["data"]) => void }) {
  const d = node.data;
  return (
    <>
      <Label text="Note on the order (optional)" hint="Shown to your team on the order, e.g. “Deliver to {{address}}”. Ask for the address in an earlier question step.">
        <textarea className={input} rows={3} value={d.note} onChange={(e) => onChange({ ...d, note: e.target.value })} />
      </Label>
      <p className="text-[11px] text-gray-500">If the cart is empty or an item sold out, the customer is told and the flow carries on.</p>
    </>
  );
}

function AiFields({ node, onChange }: { node: Of<"ai">; onChange: (d: Of<"ai">["data"]) => void }) {
  const d = node.data;
  return (
    <>
      <Label text="Extra instruction for this reply (optional)" hint="Added to the AI Center instructions, e.g. “Recommend one product and ask if they'd like to order.”">
        <textarea className={input} rows={4} value={d.instruction} onChange={(e) => onChange({ ...d, instruction: e.target.value })} />
      </Label>
      <p className="text-[11px] text-gray-500">Uses the provider, key and business information from the AI Center. If AI isn&apos;t set up, this step is skipped.</p>
    </>
  );
}

function ActionFields({ node, refs, onChange }: { node: Of<"action">; refs: Refs; onChange: (d: Of<"action">["data"]) => void }) {
  const { sequences, flows, pipelines } = refs;
  const d = node.data;
  const setAction = (i: number, a: FlowAction) => onChange({ ...d, actions: d.actions.map((x, j) => (j === i ? a : x)) });
  const blank = (t: FlowAction["type"]): FlowAction =>
    t === "add_tag" || t === "remove_tag"
      ? { type: t, tag: "" }
      : t === "set_field"
        ? { type: t, field: "", value: "" }
        : t === "clear_field"
          ? { type: t, field: "" }
          : t === "handover"
            ? { type: t }
            : t === "subscribe_sequence" || t === "unsubscribe_sequence"
              ? { type: t, sequenceId: sequences[0]?.id ?? 0 }
              : t === "start_flow"
                ? { type: t, flowId: 0 }
                : t === "move_to_stage"
                  ? { type: t, pipelineId: pipelines[0]?.id ?? 0, stageId: pipelines[0]?.stages[0]?.id ?? "" }
                  : { type: "unsubscribe" };
  return (
    <>
      {d.actions.map((a, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-gray-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <select className={input} value={a.type} onChange={(e) => setAction(i, blank(e.target.value as FlowAction["type"]))}>
              <option value="add_tag">Add tag</option>
              <option value="remove_tag">Remove tag</option>
              <option value="set_field">Set field</option>
              <option value="clear_field">Clear field</option>
              <option value="handover">Hand over to a human</option>
              <option value="unsubscribe">Unsubscribe contact</option>
              <option value="subscribe_sequence">Subscribe to sequence</option>
              <option value="unsubscribe_sequence">Unsubscribe from sequence</option>
              <option value="start_flow">Start another flow</option>
              <option value="move_to_stage">Move to pipeline stage</option>
            </select>
            <button type="button" className={removeBtn} onClick={() => onChange({ ...d, actions: d.actions.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
          {a.type === "add_tag" || a.type === "remove_tag" ? (
            <input className={input} list="tag-options" placeholder="Tag name" value={a.tag} onChange={(e) => setAction(i, { ...a, tag: e.target.value })} />
          ) : null}
          {a.type === "set_field" || a.type === "clear_field" ? (
            <input className={input} list="field-options" placeholder="Field name" value={a.field} onChange={(e) => setAction(i, { ...a, field: e.target.value })} />
          ) : null}
          {a.type === "set_field" ? (
            <input className={input} placeholder="Value (can use {{fields}})" value={a.value} onChange={(e) => setAction(i, { ...a, value: e.target.value })} />
          ) : null}
          {a.type === "subscribe_sequence" || a.type === "unsubscribe_sequence" ? (
            sequences.length ? (
              <select className={input} value={a.sequenceId} onChange={(e) => setAction(i, { ...a, sequenceId: Number(e.target.value) })}>
                <option value={0}>Choose a sequence…</option>
                {sequences.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-[11px] text-gray-500">Create a sequence in Tools → Drip sequences first.</p>
            )
          ) : null}
          {a.type === "start_flow" ? (
            <>
              <select className={input} value={a.flowId} onChange={(e) => setAction(i, { ...a, flowId: Number(e.target.value) })}>
                <option value={0}>Choose a flow…</option>
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-gray-500">The contact continues in that flow; steps after this one don&apos;t run.</p>
            </>
          ) : null}
          {a.type === "move_to_stage" ? (
            pipelines.length ? (
              <select
                className={input}
                value={`${a.pipelineId}:${a.stageId}`}
                onChange={(e) => {
                  const [pid, sid] = e.target.value.split(":");
                  setAction(i, { ...a, pipelineId: Number(pid), stageId: sid });
                }}
              >
                {pipelines.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {p.stages.map((st) => (
                      <option key={st.id} value={`${p.id}:${st.id}`}>
                        {st.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <p className="text-[11px] text-gray-500">Create a pipeline first (Pipelines in the sidebar).</p>
            )
          ) : null}
          {a.type === "handover" ? (
            <>
              <input className={input} placeholder="Note for the team (optional)" value={a.note ?? ""} onChange={(e) => setAction(i, { ...a, note: e.target.value })} />
              <p className="text-[11px] text-gray-500">The bot stops replying until an agent hands the chat back.</p>
            </>
          ) : null}
        </div>
      ))}
      <button type="button" className={smallBtn} onClick={() => onChange({ ...d, actions: [...d.actions, { type: "add_tag", tag: "" }] })}>
        + Action
      </button>
    </>
  );
}
