"use client";

import { useActionState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { createWorkspaceAction } from "./actions";

export function NewWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspaceAction, undefined);

  return (
    <form
      action={(form) => {
        // The browser knows the user's timezone; use it as the account default.
        form.set("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
        action(form);
      }}
      className="mt-4 flex flex-wrap items-end gap-3"
    >
      <div className="min-w-60 flex-1">
        <Field label="Account name">
          <Input name="name" required maxLength={80} placeholder="e.g. Acme Support Bot" />
        </Field>
      </div>
      <Button disabled={pending}>{pending ? "Creating…" : "Create"}</Button>
      {state?.error ? <p className="w-full text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}
