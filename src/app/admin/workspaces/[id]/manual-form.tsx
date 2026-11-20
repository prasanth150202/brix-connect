"use client";

import { startTransition, useActionState, useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { setWorkspaceBilling } from "../../billing-actions";

export function ManualBillingForm(props: {
  workspaceId: number;
  plans: { id: number; label: string }[];
  initial: { planId: number; status: string; trialEndsAt: string; currentPeriodEnd: string };
}) {
  const [state, action, pending] = useActionState(setWorkspaceBilling.bind(null, props.workspaceId), undefined);
  const [status, setStatus] = useState(props.initial.status);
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
        <Field label="Plan">
          <Select name="planId" defaultValue={props.initial.planId}>
            <option value={0}>Default plan</option>
            {props.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active (paid / comped)</option>
            <option value="trialing">Free trial</option>
            <option value="past_due">Payment overdue</option>
            <option value="cancelled">Cancelled</option>
            <option value="none">No subscription</option>
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {status === "trialing" ? (
          <Field label="Trial ends on">
            <Input name="trialEndsAt" type="date" defaultValue={props.initial.trialEndsAt} required />
          </Field>
        ) : null}
        {status !== "trialing" && status !== "none" ? (
          <Field label="Paid until" hint="Leave empty for no end date.">
            <Input name="currentPeriodEnd" type="date" defaultValue={props.initial.currentPeriodEnd} />
          </Field>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {state?.saved && !pending ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
