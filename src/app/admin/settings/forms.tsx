"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Checkbox, Field, Input } from "@/components/ui";
import { addDomain, updateWhitelabel, verifyDomain } from "../actions";

type Initial = {
  name: string;
  logoUrl: string;
  faviconUrl: string;
  termsUrl: string;
  privacyUrl: string;
  colors: { primary: string; accent: string; link: string };
  signupEnabled: boolean;
  onlyAdminsCreateWorkspaces: boolean;
  templateStoreEnabled: boolean;
  signupChannels: string[];
};

export function WhitelabelForm({ initial, channelOptions }: { initial: Initial; channelOptions: string[] }) {
  const [state, action, pending] = useActionState(updateWhitelabel, undefined);
  return (
    <form action={action} className="space-y-6">
      <section className="space-y-4">
        <h2 className="font-semibold">General information</h2>
        <Field label="Brand name">
          <Input name="name" defaultValue={initial.name} required maxLength={60} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Logo URL" hint="Square image, 500×500 recommended.">
            <Input name="logoUrl" type="url" defaultValue={initial.logoUrl} placeholder="https://" />
          </Field>
          <Field label="Favicon URL">
            <Input name="faviconUrl" type="url" defaultValue={initial.faviconUrl} placeholder="https://" />
          </Field>
          <Field label="Terms of Service URL">
            <Input name="termsUrl" type="url" defaultValue={initial.termsUrl} placeholder="https://" />
          </Field>
          <Field label="Privacy Policy URL">
            <Input name="privacyUrl" type="url" defaultValue={initial.privacyUrl} placeholder="https://" />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold">Colors</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {(["primary", "accent", "link"] as const).map((k) => (
            <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
              <div className="flex gap-2">
                <input type="color" defaultValue={initial.colors[k]} name={k} className="h-9 w-12 cursor-pointer rounded border border-border" />
              </div>
            </Field>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Sign-up</h2>
        <Checkbox name="signupEnabled" defaultChecked={initial.signupEnabled} label="Allow new sign-ups" hint="When off, only existing users can log in." />
        <Checkbox
          name="onlyAdminsCreateWorkspaces"
          defaultChecked={initial.onlyAdminsCreateWorkspaces}
          label="Only admins can create bot accounts"
        />
        <Checkbox name="templateStoreEnabled" defaultChecked={initial.templateStoreEnabled} label="Enable template store" />
        <div>
          <p className="mb-2 text-sm font-medium">Channels offered when creating an account</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {channelOptions.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="signupChannels" value={c} defaultChecked={initial.signupChannels.includes(c)} className="accent-[var(--brand-primary)]" />
                {c}
              </label>
            ))}
          </div>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
        {state?.saved ? <span className="text-sm text-green-700">Saved</span> : null}
        {state?.error ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}

export function DomainForm() {
  const [state, action, pending] = useActionState(addDomain, undefined);
  return (
    <form action={action} className="mt-4 flex flex-wrap items-start gap-2">
      <div className="min-w-60 flex-1">
        <Input name="host" placeholder="app.yourbrand.com" required />
      </div>
      <Button variant="secondary" disabled={pending}>
        Add domain
      </Button>
      {state?.error ? <p className="w-full text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}

export function VerifyButton({ host }: { host: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await verifyDomain(host);
            setMsg({ ok: r.ok, text: r.message });
          })
        }
        className="rounded-md border border-amber-300 bg-surface px-3 py-1 font-medium"
      >
        {pending ? "Checking DNS…" : "Verify"}
      </button>
      {msg ? <span className={msg.ok ? "text-green-700" : "text-red-700"}>{msg.text}</span> : null}
    </div>
  );
}
