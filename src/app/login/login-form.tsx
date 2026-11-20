"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@/components/ui";
import { saveNameAction, sendCodeAction, verifyCodeAction } from "./actions";

type Step = "email" | "code" | "name";

export function LoginForm({ needsName }: { needsName: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(needsName ? "name" : "email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(fn: () => Promise<void>) {
    setError(null);
    start(fn);
  }

  if (step === "email") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await sendCodeAction(email);
            if (!r.ok) return setError(r.error);
            setNotice(`We sent a 6-digit code to ${email}.`);
            setStep("code");
          });
        }}
      >
        <Field label="Email">
          <Input type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button className="w-full" disabled={pending}>
          {pending ? "Sending…" : "Continue with email"}
        </Button>
      </form>
    );
  }

  if (step === "code") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await verifyCodeAction(email, code);
            if (!r.ok) return setError(r.error);
            if (r.isNewUser) setStep("name");
            else router.replace("/app");
          });
        }}
      >
        {notice ? <p className="text-sm text-muted">{notice}</p> : null}
        <Field label="Login code">
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="text-center font-mono text-lg tracking-[0.5em]"
          />
        </Field>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button className="w-full" disabled={pending || code.length !== 6}>
          {pending ? "Checking…" : "Log in"}
        </Button>
        <button
          type="button"
          className="w-full text-sm text-muted hover:text-foreground"
          onClick={() => {
            setCode("");
            setError(null);
            setStep("email");
          }}
        >
          Use a different email
        </button>
      </form>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await saveNameAction(name);
          if (!r.ok) return setError(r.error);
          router.replace("/app");
        });
      }}
    >
      <p className="text-sm text-muted">Welcome! What should we call you?</p>
      <Field label="Your name">
        <Input autoComplete="name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <Button className="w-full" disabled={pending}>
        {pending ? "Saving…" : "Continue"}
      </Button>
    </form>
  );
}
