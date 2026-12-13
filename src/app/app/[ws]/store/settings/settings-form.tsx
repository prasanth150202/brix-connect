"use client";

import { useActionState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { saveSettingsAction } from "../actions";

export function StoreSettingsForm({ wsId, currency, shipping, disabled }: { wsId: string; currency: string; shipping: string; disabled: boolean }) {
  const [state, action, pending] = useActionState(saveSettingsAction.bind(null, wsId), undefined);
  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={disabled} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Currency" hint="Three-letter code, like INR or USD. Prices use this for every product.">
            <Input name="currency" defaultValue={currency} maxLength={3} required className="uppercase" />
          </Field>
          <Field label="Shipping cost" hint="One flat amount added to every order. 0 for free shipping.">
            <Input name="shipping" defaultValue={shipping} inputMode="decimal" required />
          </Field>
        </div>
        {state?.error ? (
          <p role="alert" className="text-sm text-red-700">
            {state.error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <Button disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
          {state?.saved && !pending ? <span className="text-sm text-green-700">Saved</span> : null}
        </div>
      </fieldset>
    </form>
  );
}
