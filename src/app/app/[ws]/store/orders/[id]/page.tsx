import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireWorkspace } from "@/lib/auth";
import { CommerceError, getOrder } from "@/lib/commerce";
import { parseId } from "@/lib/api";
import { formatMinor } from "@/lib/money";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { OrderPaymentBadge, OrderStatusBadge } from "../../badges";
import { OrderActions } from "./order-actions";

export const metadata: Metadata = { title: "Order" };

export default async function OrderPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const orderId = parseId(id);
  if (!orderId) notFound();
  const order = await getOrder(workspace.id, orderId).catch((e) => {
    if (e instanceof CommerceError) notFound();
    throw e;
  });
  const [contact] = order.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, order.contactId)) : [];
  const money = (n: number) => formatMinor(n, order.currency);
  const base = `/app/${workspace.id}/store`;

  return (
    <div className="space-y-6">
      <Link href={base} className="text-sm text-muted hover:text-foreground">
        ← Orders
      </Link>
      <PageHeader
        title={`Order #${order.number}`}
        description={`Placed ${order.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: workspace.timezone })}`}
        actions={
          <>
            <OrderPaymentBadge paid={order.paidAt !== null} />
            <OrderStatusBadge status={order.status} />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Table head={["Item", "Price", "Qty", "Total"]}>
            {order.items.map((i, n) => (
              <tr key={n}>
                <Td className="font-medium">{i.name}</Td>
                <Td className="tabular-nums">{money(i.unitPriceMinor)}</Td>
                <Td>{i.quantity}</Td>
                <Td className="tabular-nums">{money(i.unitPriceMinor * i.quantity)}</Td>
              </tr>
            ))}
          </Table>
          <Card>
            <dl className="ml-auto grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm tabular-nums">
              <dt className="text-muted">Items</dt>
              <dd className="text-right">{money(order.subtotalMinor)}</dd>
              <dt className="text-muted">Shipping</dt>
              <dd className="text-right">{money(order.shippingMinor)}</dd>
              {order.discountMinor > 0 ? (
                <>
                  <dt className="text-muted">Discount</dt>
                  <dd className="text-right">−{money(order.discountMinor)}</dd>
                </>
              ) : null}
              <dt className="border-t border-border pt-2 font-semibold">Total</dt>
              <dd className="border-t border-border pt-2 text-right font-semibold">{money(order.totalMinor)}</dd>
            </dl>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-2 font-semibold">Customer</h2>
            {contact ? (
              <p className="text-sm">
                {contact.name ?? "Unnamed contact"}
                {contact.phone ? <span className="block text-muted">{contact.phone}</span> : null}
                {contact.email ? <span className="block text-muted">{contact.email}</span> : null}
              </p>
            ) : (
              <p className="text-sm text-muted">This contact was deleted.</p>
            )}
            {order.note ? (
              <>
                <h3 className="mb-1 mt-4 text-sm font-medium">Note from customer</h3>
                <p className="whitespace-pre-wrap text-sm text-muted">{order.note}</p>
              </>
            ) : null}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Manage</h2>
            <OrderActions
              wsId={String(workspace.id)}
              orderId={order.id}
              status={order.status}
              paid={order.paidAt !== null}
              disabled={role === "viewer"}
              discount={order.discountMinor > 0 ? String(order.discountMinor / 100) : ""}
              currency={order.currency}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
