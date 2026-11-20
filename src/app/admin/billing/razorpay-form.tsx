"use client";

import { startTransition, useActionState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { saveRazorpay } from "../billing-actions";

export function RazorpayForm({ keyId, configured }: { keyId: string; configured: boolean }) {
  const [state, action, pending] = useActionState(saveRazorpay, undefined);
  const keep = configured ? "Leave blank to keep the saved value" : undefined;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-4"
    >
      <Field label="Key ID">
        <Input name="keyId" defaultValue={keyId} placeholder="rzp_live_…" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Key secret" hint={keep}>
          <Input name="keySecret" type="password" autoComplete="off" />
        </Field>
        <Field label="Webhook secret" hint={keep ?? "Any strong random string; enter the same one in Razorpay."}>
          <Input name="webhookSecret" type="password" autoComplete="off" />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Checking with Razorpay…" : "Save"}</Button>
        {state?.saved && !pending ? <span className="text-sm text-green-700">Saved and verified</span> : null}
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
