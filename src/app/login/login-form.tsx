"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@/components/ui";
import { passwordLoginAction, saveNameAction } from "./actions";

type Step = "login" | "name";

export function LoginForm({ needsName }: { needsName: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(needsName ? "name" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(fn: () => Promise<void>) {
    setError(null);
    start(fn);
  }

  if (step === "login") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await passwordLoginAction(email, password);
            if (!r.ok) return setError(r.error);
            setPassword("");
            if (r.isNewUser) setStep("name");
            else router.replace("/app");
          });
        }}
      >
        <Field label="Email">
          <Input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button className="w-full" disabled={pending}>
          {pending ? "Logging in…" : "Log in"}
        </Button>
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
