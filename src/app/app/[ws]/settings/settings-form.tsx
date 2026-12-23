"use client";

import { useActionState } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import { updateWorkspaceSettings } from "../../actions";

type Initial = {
  name: string;
  timezone: string;
  country: string;
  brandColor: string;
  devMode: boolean;
  welcomeFlowId: number | null;
  fallbackFlowId: number | null;
};

export function SettingsForm({
  wsId,
  initial,
  flows,
  disabled,
}: {
  wsId: string;
  initial: Initial;
  flows: { id: number; name: string }[];
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(updateWorkspaceSettings.bind(null, wsId), undefined);
  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={disabled} className="space-y-4">
        <Field label="Account name">
          <Input name="name" defaultValue={initial.name} required maxLength={80} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Welcome flow" hint="Sent when a new contact sends their first message.">
            <Select name="welcomeFlowId" defaultValue={initial.welcomeFlowId ?? ""}>
              <option value="">None</option>
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Fallback flow" hint="Sent when a message matches nothing else.">
            <Select name="fallbackFlowId" defaultValue={initial.fallbackFlowId ?? ""}>
              <option value="">None</option>
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Timezone" hint="Dates in the app are shown in this timezone. Also used when a contact's is unknown.">
            <Input name="timezone" defaultValue={initial.timezone} />
          </Field>
          <Field label="Default country" hint="Two-letter code, e.g. IN">
            <Input name="country" defaultValue={initial.country} maxLength={2} />
          </Field>
          <Field label="Brand color" hint="Webchat header and buttons.">
            <Input name="brandColor" defaultValue={initial.brandColor} placeholder="#1e3a8a" />
          </Field>
        </div>
        <Checkbox
          name="devMode"
          defaultChecked={initial.devMode}
          label="Development mode"
          hint="While you build, the bot only replies to contacts tagged “tester”. Team members using the webchat preview are tagged automatically."
        />
      </fieldset>
      <div className="flex items-center gap-3">
        <Button disabled={disabled || pending}>{pending ? "Saving…" : "Save"}</Button>
        {state?.saved ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
