"use client";

import { startTransition, useActionState, useTransition } from "react";
import { Button, Input, Select } from "@/components/ui";
import { inviteMember } from "./actions";

export function InviteForm({ wsId }: { wsId: string }) {
  const [state, action, pending] = useActionState(inviteMember.bind(null, wsId), undefined);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        startTransition(() => {
          action(data);
          form.reset();
        });
      }}
      className="mt-4 space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        <Input name="email" type="email" required placeholder="colleague@company.com" className="min-w-60 flex-1" />
        <Select name="role" defaultValue="agent" className="w-36" aria-label="Role">
          <option value="admin">Admin</option>
          <option value="agent">Agent</option>
          <option value="viewer">Viewer</option>
        </Select>
        <Button disabled={pending}>{pending ? "Inviting…" : "Invite"}</Button>
      </div>
      {state?.saved && !pending ? <p className="text-sm text-green-700">{state.saved}</p> : null}
      {state?.error && !pending ? <p className="text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}

export function RoleSelect({ action, value }: { action: (role: string) => Promise<void>; value: string }) {
  const [pending, start] = useTransition();
  return (
    <Select
      defaultValue={value}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.value;
        start(() => action(v));
      }}
      className="w-32"
      aria-label="Role"
    >
      <option value="admin">Admin</option>
      <option value="agent">Agent</option>
      <option value="viewer">Viewer</option>
    </Select>
  );
}
