import { Badge } from "@/components/ui";

const TONE = { pending: "amber", processing: "amber", shipped: "gray", completed: "green", cancelled: "red" } as const;

export function OrderStatusBadge({ status }: { status: keyof typeof TONE }) {
  return <Badge tone={TONE[status]}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}

export function OrderPaymentBadge({ paid }: { paid: boolean }) {
  return paid ? <Badge tone="green">Paid</Badge> : <Badge>Unpaid</Badge>;
}
