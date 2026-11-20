"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import type { ConditionRule, FlowAction } from "@/lib/flows/types";
import { ActionsEditor, ConditionsEditor, SuggestionLists, type Refs } from "../../flows/[id]/panel";
import { saveRule } from "../actions";

type Event = { id: string; label: string; filter?: "tag" | "field" | "stage" };
type Initial = {
  name: string;
  event: string;
  eventFilter: string;
  conditions: { match: "all" | "any"; rules: ConditionRule[] };
  actions: FlowAction[];
  active: boolean;
};

export function RuleEditor(props: {
  wsId: string;
  ruleId: number;
  readOnly: boolean;
  events: Event[];
  tags: string[];
  fields: string[];
  refs: Refs;
  initial: Initial;
}) {
  const [rule, setRule] = useState(props.initial);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const event = props.events.find((e) => e.id === rule.event);
  const set = (patch: Partial<Initial>) => setRule((r) => ({ ...r, ...patch }));
  const section = "space-y-3 rounded-xl border border-border bg-surface p-5";

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setStatus(null);
        start(async () => {
          const r = await saveRule(props.wsId, props.ruleId, rule);
          setStatus(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.error ?? "Couldn't save" });
        });
      }}
    >
      <SuggestionLists tags={props.tags} fields={props.fields} />
      <fieldset disabled={props.readOnly} className="space-y-5">
        <div className={section}>
          <Field label="Rule name">
            <Input value={rule.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} />
          </Field>
          <Checkbox checked={rule.active} onChange={(e) => set({ active: e.target.checked })} label="Rule is on" />
        </div>

        <div className={section}>
          <h2 className="font-semibold">When</h2>
          <Select value={rule.event} onChange={(e) => set({ event: e.target.value, eventFilter: "" })} aria-label="Event">
            {props.events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.label}
              </option>
            ))}
          </Select>
          {event?.filter === "tag" ? (
            <Field label="Only for this tag" hint="Leave empty for any tag.">
              <Input list="tag-options" value={rule.eventFilter} onChange={(e) => set({ eventFilter: e.target.value })} />
            </Field>
          ) : null}
          {event?.filter === "field" ? (
            <Field label="Only for this field" hint="Leave empty for any field.">
              <Input list="field-options" value={rule.eventFilter} onChange={(e) => set({ eventFilter: e.target.value })} />
            </Field>
          ) : null}
          {event?.filter === "stage" ? (
            <Field label="Only for this stage">
              <Select value={rule.eventFilter} onChange={(e) => set({ eventFilter: e.target.value })}>
                <option value="">Any stage</option>
                {props.refs.pipelines.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {p.stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>

        <div className={section}>
          <h2 className="font-semibold">Only if (optional)</h2>
          <ConditionsEditor value={rule.conditions} onChange={(conditions) => set({ conditions })} />
          {rule.conditions.rules.length === 0 ? <p className="text-xs text-muted">No conditions: the rule runs every time.</p> : null}
        </div>

        <div className={section}>
          <h2 className="font-semibold">Then</h2>
          <ActionsEditor value={rule.actions} refs={props.refs} onChange={(actions) => set({ actions })} />
        </div>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button disabled={props.readOnly || pending}>{pending ? "Saving…" : "Save rule"}</Button>
        {status ? <span className={`text-sm ${status.ok ? "text-green-700" : "text-red-600"}`}>{status.text}</span> : null}
      </div>
      <p className="text-xs text-muted">
        Rules run in the background within a few seconds. A rule&apos;s own actions can trigger other rules, up to 3 levels deep.
      </p>
    </form>
  );
}
