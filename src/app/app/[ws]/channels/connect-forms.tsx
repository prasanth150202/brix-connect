"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";
import { Button, Field, Input } from "@/components/ui";
import { connectInstagram, connectMessenger, connectTelegram, connectWhatsApp, type ConnectState } from "./actions";

type Action = (state: ConnectState, form: FormData) => Promise<ConnectState>;

function ConnectCard({
  title,
  blurb,
  action,
  steps,
  children,
}: {
  title: string;
  blurb: string;
  action: Action;
  steps: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <div className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-0.5 text-sm text-muted">{blurb}</p>
        </div>
        <Button variant="secondary" type="button" onClick={() => setOpen(!open)}>
          {open ? "Cancel" : "Connect"}
        </Button>
      </div>
      {state?.connected && !pending ? <p className="mt-3 text-sm text-green-700">Connected {state.connected}.</p> : null}
      {open ? (
        <form
          // Submit manually so React doesn't clear the fields after a failed attempt.
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => formAction(data));
          }}
          className="mt-4 space-y-3 border-t border-border pt-4"
        >
          <details className="text-sm text-muted">
            <summary className="cursor-pointer text-link">Where do I find these?</summary>
            <div className="mt-2 space-y-1">{steps}</div>
          </details>
          {children}
          {state?.error && !pending ? <p className="text-sm text-red-600">{state.error}</p> : null}
          <Button disabled={pending}>{pending ? "Checking with the provider…" : `Connect ${title}`}</Button>
        </form>
      ) : null}
    </div>
  );
}

export function ConnectForms({ wsId }: { wsId: string }) {
  return (
    <div className="grid gap-4">
      <ConnectCard
        title="WhatsApp"
        blurb="WhatsApp Business Platform (Cloud API)."
        action={connectWhatsApp.bind(null, wsId)}
        steps={
          <ol className="list-decimal space-y-1 pl-5">
            <li>In Meta Business Suite, add the phone number to a WhatsApp Business Account.</li>
            <li>In the Meta app dashboard, open WhatsApp → API Setup to see the Phone number ID and WhatsApp Business Account ID.</li>
            <li>Create a System User in Business Settings with the whatsapp_business_messaging permission and generate a permanent token.</li>
            <li>
              In that same Meta app, set the platform&apos;s webhook URL and verify token, subscribe to messages, and publish the app.
              Meta doesn&apos;t deliver real messages for unpublished apps.
            </li>
          </ol>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone number ID">
            <Input name="phoneNumberId" inputMode="numeric" required />
          </Field>
          <Field label="WhatsApp Business Account ID">
            <Input name="wabaId" inputMode="numeric" required />
          </Field>
        </div>
        <Field label="Permanent access token">
          <Input name="accessToken" type="password" autoComplete="off" required />
        </Field>
      </ConnectCard>

      <ConnectCard
        title="Messenger"
        blurb="Reply to messages sent to your Facebook Page."
        action={connectMessenger.bind(null, wsId)}
        steps={
          <ol className="list-decimal space-y-1 pl-5">
            <li>Your Page ID is under Page → About → Page transparency.</li>
            <li>Generate a Page access token with pages_messaging permission (Meta app → Messenger → Settings).</li>
          </ol>
        }
      >
        <Field label="Facebook Page ID">
          <Input name="pageId" inputMode="numeric" required />
        </Field>
        <Field label="Page access token">
          <Input name="pageAccessToken" type="password" autoComplete="off" required />
        </Field>
      </ConnectCard>

      <ConnectCard
        title="Instagram"
        blurb="Instagram Direct messages for a professional account."
        action={connectInstagram.bind(null, wsId)}
        steps={
          <ol className="list-decimal space-y-1 pl-5">
            <li>Link the Instagram professional account to a Facebook Page.</li>
            <li>In Instagram settings, turn on “Allow access to messages”.</li>
            <li>Use that Page&apos;s ID and a Page access token with instagram_manage_messages permission.</li>
          </ol>
        }
      >
        <Field label="Linked Facebook Page ID">
          <Input name="pageId" inputMode="numeric" required />
        </Field>
        <Field label="Page access token">
          <Input name="pageAccessToken" type="password" autoComplete="off" required />
        </Field>
      </ConnectCard>

      <ConnectCard
        title="Telegram"
        blurb="A Telegram bot that talks to your contacts."
        action={connectTelegram.bind(null, wsId)}
        steps={
          <ol className="list-decimal space-y-1 pl-5">
            <li>Open @BotFather in Telegram and send /newbot.</li>
            <li>Copy the token it gives you (looks like 123456:ABC-…).</li>
          </ol>
        }
      >
        <Field label="Bot token">
          <Input name="botToken" type="password" autoComplete="off" required />
        </Field>
      </ConnectCard>
    </div>
  );
}
