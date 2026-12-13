"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@/components/ui";
import { orderAction, type OrderOp } from "../../actions";

type Status = "pending" | "processing" | "shipped" | "completed" | "cancelled";
const NEXT: Partial<Record<Status, { status: Status; label: string }>> = {
  pending: { status: "processing", label: "Start processing" },
  processing: { status: "shipped", label: "Mark as shipped" },
  shipped: { status: "completed", label: "Mark as completed" },
};

export function OrderActions({
  wsId,
  orderId,
  status,
  paid,
  disabled,
  discount,
  currency,
}: {
  wsId: string;
  orderId: number;
  status: Status;
  paid: boolean;
  disabled: boolean;
  discount: string;
  currency: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const router = useRouter();
  const run = (op: OrderOp) =>
    start(async () => {
      const r = await orderAction(wsId, orderId, op);
      setError(r.error);
      if (!r.error) router.refresh();
    });
  const next = NEXT[status];
  const open = status === "pending" || status === "processing";

  return (
    <div className="space-y-3">
      {status === "cancelled" ? <p className="text-sm text-muted">This order was cancelled. Any stock was returned.</p> : null}
      {!paid && status !== "cancelled" ? (
        <Button className="w-full" disabled={disabled || pending} onClick={() => run({ op: "paid" })}>
          Mark as paid
        </Button>
      ) : null}
      {next ? (
        <Button variant="secondary" className="w-full" disabled={disabled || pending} onClick={() => run({ op: "status", status: next.status })}>
          {next.label}
        </Button>
      ) : null}
      {!paid && open ? (
        <form
          className="space-y-2 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            run({ op: "discount", amount: String(new FormData(e.currentTarget).get("discount") ?? "") });
          }}
        >
          <Field label={`Discount (${currency})`} hint="Taken off the total. Leave empty for none.">
            <Input name="discount" defaultValue={discount} inputMode="decimal" placeholder="0" disabled={disabled} />
          </Field>
          <Button variant="secondary" className="w-full" disabled={disabled || pending}>
            Save discount
          </Button>
        </form>
      ) : null}
      {status !== "cancelled" && status !== "completed" ? (
        <Button
          variant="danger"
          className="w-full"
          disabled={disabled || pending}
          onClick={() => {
            if (confirm("Cancel this order? Stock goes back on sale. If it was paid, you'll need to refund the customer yourself.")) run({ op: "cancel" });
          }}
        >
          Cancel order
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
