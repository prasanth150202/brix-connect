"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import type { SequenceStep } from "@/db/schema";
import { saveSequence } from "../actions";

export function SequenceEditor(props: {
  wsId: string;
  sequenceId: number;
  readOnly: boolean;
  initial: { name: string; active: boolean; steps: SequenceStep[] };
  flows: { id: number; name: string }[];
}) {
  const [name, setName] = useState(props.initial.name);
  const [active, setActive] = useState(props.initial.active);
  const [steps, setSteps] = useState(props.initial.steps);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const update = (i: number, s: SequenceStep) => setSteps(steps.map((x, j) => (j === i ? s : x)));

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setStatus(null);
        start(async () => {
          const r = await saveSequence(props.wsId, props.sequenceId, { name, active, steps });
          setStatus(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.error ?? "Couldn't save" });
        });
      }}
    >
      <fieldset disabled={props.readOnly} className="space-y-5">
        <div className="rounded-xl border border-border bg-surface p-5">
          <Field label="Sequence name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <div className="mt-4">
            <Checkbox
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              label="Active"
              hint="When paused, scheduled steps are skipped and the contacts' enrollments end."
            />
          </div>
        </div>

        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={s.id} className="rounded-xl border border-border bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-semibold">Step {i + 1}</span>
                {steps.length > 1 ? (
                  <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-end gap-3 text-sm">
                <span className="pb-2 text-muted">Wait</span>
                <Input
                  type="number"
                  min={1}
                  max={10000}
                  value={s.delay.amount}
                  onChange={(e) => update(i, { ...s, delay: { ...s.delay, amount: Math.max(1, Math.round(Number(e.target.value) || 1)) } })}
                  className="w-24"
                  aria-label={`Step ${i + 1} delay`}
                />
                <Select
                  value={s.delay.unit}
                  onChange={(e) => update(i, { ...s, delay: { ...s.delay, unit: e.target.value as SequenceStep["delay"]["unit"] } })}
                  className="w-auto"
                  aria-label={`Step ${i + 1} delay unit`}
                >
                  <option value="minutes">minutes</option>
                  <option value="hours">hours</option>
                  <option value="days">days</option>
                </Select>
                <span className="pb-2 text-muted">{i === 0 ? "after subscribing, then send" : "after the previous step, then send"}</span>
                <Select
                  value={s.flowId ?? 0}
                  onChange={(e) => update(i, { ...s, flowId: Number(e.target.value) || null })}
                  className="min-w-48 flex-1"
                  aria-label={`Step ${i + 1} flow`}
                >
                  <option value={0}>Choose a flow…</option>
                  {props.flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              </div>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => setSteps([...steps, { id: crypto.randomUUID().slice(0, 8), delay: { amount: 1, unit: "days" }, flowId: null }])}
          disabled={steps.length >= 50}
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          + Add step
        </button>
        <p className="text-xs text-muted">
          Changes apply to future steps of contacts already in the sequence. On WhatsApp, steps sent more than 24 hours after the
          contact&apos;s last message need a flow that starts with a template.
        </p>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button disabled={props.readOnly || pending}>{pending ? "Saving…" : "Save sequence"}</Button>
        {status ? <span className={`text-sm ${status.ok ? "text-green-700" : "text-red-600"}`}>{status.text}</span> : null}
      </div>
    </form>
  );
}
