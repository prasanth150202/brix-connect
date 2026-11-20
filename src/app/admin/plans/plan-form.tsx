"use client";

import { startTransition, useActionState } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import type { schema } from "@/db";
import { savePlan } from "../billing-actions";

type Plan = typeof schema.plans.$inferSelect;

export function PlanForm({ plan }: { plan: Plan | null }) {
  const [state, action, pending] = useActionState(savePlan.bind(null, plan?.id ?? null), undefined);
  const l = plan?.limits;
  const f = plan?.features ?? { ai: true, broadcasts: true, sequences: true, automations: true };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan name">
          <Input name="name" defaultValue={plan?.name ?? ""} required maxLength={60} placeholder="e.g. Growth" />
        </Field>
        <Field label="Short description">
          <Input name="description" defaultValue={plan?.description ?? ""} maxLength={300} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Price" hint="0 = free">
          <Input name="price" type="number" min={0} step="0.01" defaultValue={plan ? plan.priceAmount / 100 : 0} />
        </Field>
        <Field label="Currency">
          <Select name="currency" defaultValue={plan?.currency ?? "INR"}>
            {["INR", "USD", "EUR", "GBP", "AED", "SGD"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Billed">
          <Select name="interval" defaultValue={plan?.interval ?? "monthly"}>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </Select>
        </Field>
        <Field label="Free trial (days)">
          <Input name="trialDays" type="number" min={0} max={365} defaultValue={plan?.trialDays ?? 0} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Max contacts" hint="Empty = unlimited">
          <Input name="contacts" type="number" min={0} defaultValue={l?.contacts ?? ""} />
        </Field>
        <Field label="Max channels" hint="Not counting website chat">
          <Input name="channels" type="number" min={0} defaultValue={l?.channels ?? ""} />
        </Field>
        <Field label="Max team members">
          <Input name="members" type="number" min={1} defaultValue={l?.members ?? ""} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Checkbox name="ai" defaultChecked={f.ai} label="AI replies" />
        <Checkbox name="broadcasts" defaultChecked={f.broadcasts} label="Broadcasts" />
        <Checkbox name="sequences" defaultChecked={f.sequences} label="Drip sequences" />
        <Checkbox name="automations" defaultChecked={f.automations} label="Triggers & actions" />
      </div>
      <div className="flex flex-wrap gap-6">
        <Checkbox name="isDefault" defaultChecked={plan?.isDefault ?? false} label="Default for new accounts" />
        <Checkbox name="isPublic" defaultChecked={plan?.isPublic ?? true} label="Clients can choose it" hint="Hidden plans can only be assigned by you." />
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : plan ? "Save changes" : "Create plan"}</Button>
        {state?.saved && !pending ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
