import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, and, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireWorkspace } from "@/lib/auth";
import { formatMinor } from "@/lib/money";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { OrderPaymentBadge, OrderStatusBadge } from "./badges";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ status?: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireWorkspace(ws);
  const base = `/app/${workspace.id}/store`;
  const statuses = schema.orderStatus.enumValues;
  const picked = (await searchParams).status;
  const status = statuses.find((s) => s === picked);

  const rows = await db
    .select({
      o: schema.orders,
      contact: schema.contacts.name,
      lines: sql<number>`(select coalesce(sum(quantity), 0)::int from order_items i where i.order_id = ${schema.orders.id})`,
    })
    .from(schema.orders)
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.orders.contactId))
    .where(and(eq(schema.orders.workspaceId, workspace.id), status ? eq(schema.orders.status, status) : undefined))
    .orderBy(desc(schema.orders.id))
    .limit(200);

  const chip = (href: string, label: string, on: boolean) => (
    <Link
      key={label}
      href={href}
      className={"rounded-full border px-3 py-1 text-xs font-medium capitalize transition " + (on ? "border-brand bg-brand/10 text-brand" : "border-border text-muted hover:text-foreground")}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Orders" description="Orders customers place in chat. Mark them paid when the money arrives, and move them along as you ship." />
      <div className="flex flex-wrap gap-2">
        {chip(base, "All", !status)}
        {statuses.map((s) => chip(`${base}?status=${s}`, s, status === s))}
      </div>
      <Table head={["Order", "Customer", "Items", "Total", "Payment", "Status", "Placed"]} empty={rows.length ? undefined : status ? `No ${status} orders.` : "No orders yet. They appear here when a customer checks out."}>
        {rows.map(({ o, contact, lines }) => (
          <tr key={o.id}>
            <Td className="font-medium">
              <Link href={`${base}/orders/${o.id}`} className="hover:text-brand hover:underline">
                #{o.number}
              </Link>
            </Td>
            <Td>{contact ?? <Badge>Deleted contact</Badge>}</Td>
            <Td>{lines}</Td>
            <Td className="tabular-nums">{formatMinor(o.totalMinor, o.currency)}</Td>
            <Td>
              <OrderPaymentBadge paid={o.paidAt !== null} />
            </Td>
            <Td>
              <OrderStatusBadge status={o.status} />
            </Td>
            <Td className="whitespace-nowrap text-muted">{o.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: workspace.timezone })}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
