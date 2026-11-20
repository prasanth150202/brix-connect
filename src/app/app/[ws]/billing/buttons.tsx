"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { cancelSubscription, choosePlan } from "./actions";

export function ChoosePlanButton({ wsId, planId, label }: { wsId: string; planId: number; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await choosePlan(wsId, planId);
            if (r?.error) setError(r.error);
          })
        }
        className="w-full"
      >
        {pending ? "Opening payment…" : label}
      </Button>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

export function CancelButton({ wsId }: { wsId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="mt-4 text-sm">
      {confirm ? (
        <span className="flex flex-wrap items-center gap-3">
          <span>Cancel at the end of the paid period?</span>
          <Button
            variant="danger"
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await cancelSubscription(wsId);
                setMsg(r.error ?? "Cancelled. You keep access until the end of the paid period.");
                setConfirm(false);
              })
            }
          >
            Yes, cancel
          </Button>
          <button type="button" className="text-muted hover:underline" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        </span>
      ) : (
        <button type="button" className="text-red-600 hover:underline" onClick={() => setConfirm(true)}>
          Cancel subscription
        </button>
      )}
      {msg ? <p className="mt-2 text-muted">{msg}</p> : null}
    </div>
  );
}
