"use client";

import { useActionState } from "react";
import { Button, Checkbox, Field, Input } from "@/components/ui";
import { addAdmin } from "../actions";

const labels: Record<string, string> = {
  settings: "Settings",
  workspaces: "Bot accounts",
  users: "Users",
  analytics: "Analytics",
  billing: "Billing",
};

export function AddAdminForm({ perms }: { perms: string[] }) {
  const [state, action, pending] = useActionState(addAdmin, undefined);
  return (
    <form action={action} className="mt-4 space-y-4">
      <Field label="Email" hint="They log in with this email on your domain.">
        <Input name="email" type="email" required />
      </Field>
      <Checkbox name="superAdmin" label="Super admin" hint="Full access, including managing admins and domains." />
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {perms.map((p) => (
          <label key={p} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={p} className="accent-[var(--brand-primary)]" />
            {labels[p]}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save admin"}</Button>
        {state?.saved ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
