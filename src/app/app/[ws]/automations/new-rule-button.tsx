"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { createRule } from "./actions";

export function NewRuleButton({ wsId }: { wsId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="text-right">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await createRule(wsId);
            if (r?.error) setError(r.error);
          })
        }
      >
        New rule
      </Button>
      {error ? <p className="mt-1 max-w-xs text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
