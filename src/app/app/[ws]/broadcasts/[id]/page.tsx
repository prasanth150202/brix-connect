import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateTime } from "@/lib/dates";
import { canManage, requireWorkspace } from "@/lib/auth";
import { broadcastStats } from "@/lib/broadcasts";
import { Badge, Button, Card, PageHeader, Stat, Table, Td } from "@/components/ui";
import { cancelBroadcast } from "../actions";
import { AutoRefresh } from "./auto-refresh";

export const metadata: Metadata = { title: "Broadcast" };

export default async function BroadcastPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [row] = await db
    .select({ b: schema.broadcasts, channel: schema.channels })
    .from(schema.broadcasts)
    .innerJoin(schema.channels, eq(schema.broadcasts.channelId, schema.channels.id))
    .where(and(eq(schema.broadcasts.id, Number(id) || 0), eq(schema.broadcasts.workspaceId, workspace.id)));
  if (!row) notFound();
  const { b, channel } = row;
  const stats = await broadcastStats(b.id);
  const failures = await db
    .select({ name: schema.contacts.name, error: schema.broadcastRecipients.error })
    .from(schema.broadcastRecipients)
    .innerJoin(schema.contacts, eq(schema.broadcastRecipients.contactId, schema.contacts.id))
    .where(and(eq(schema.broadcastRecipients.broadcastId, b.id), eq(schema.broadcastRecipients.status, "failed")))
    .orderBy(desc(schema.broadcastRecipients.contactId))
    .limit(20);
  const live = b.status === "scheduled" || b.status === "sending";
  const pct = (n: number) => (stats.total ? `${Math.round((n / stats.total) * 100)}%` : "—");
  const c = b.content;

  return (
    <div className="max-w-4xl space-y-6">
      {live ? <AutoRefresh seconds={4} /> : null}
      <Link href={`/app/${workspace.id}/broadcasts`} className="text-sm text-muted hover:text-foreground">
        ← Broadcasts
      </Link>
      <PageHeader
        title={b.name}
        description={`${channel.name} · ${b.status === "scheduled" && b.scheduledAt ? `scheduled for ${formatDateTime(b.scheduledAt, workspace.timezone)}` : b.status}`}
        actions={
          live && canManage(role) ? (
            <form action={cancelBroadcast.bind(null, String(workspace.id), b.id)}>
              <Button variant="danger">Cancel</Button>
            </form>
          ) : (
            <Badge tone={b.status === "sent" ? "green" : b.status === "cancelled" ? "red" : "gray"}>{b.status}</Badge>
          )
        }
      />
      <div className="grid gap-4 sm:grid-cols-5">
        <Stat label="Recipients" value={stats.total} sub={b.status === "scheduled" ? "Fixed when sending starts" : undefined} />
        <Stat label="Sent" value={stats.sent} sub={pct(stats.sent)} />
        <Stat label="Delivered" value={stats.delivered} sub={channel.type === "whatsapp" ? pct(stats.delivered) : "WhatsApp only"} />
        <Stat label="Read" value={stats.read} sub={channel.type === "whatsapp" ? pct(stats.read) : "WhatsApp only"} />
        <Stat label="Failed" value={stats.failed} sub={stats.skipped ? `${stats.skipped} skipped` : undefined} />
      </div>
      <Card>
        <h2 className="font-semibold">Content</h2>
        <p className="mt-2 whitespace-pre-wrap text-sm">
          {c.kind === "text" ? c.text : c.kind === "flow" ? `Starts flow #${c.flowId}` : `WhatsApp template #${c.templateId}`}
        </p>
        <p className="mt-2 text-xs text-muted">
          Audience: {b.audience.includeTags.length ? `tagged ${b.audience.includeTags.join(", ")}` : "everyone on the channel"}
          {b.audience.excludeTags.length ? `, except ${b.audience.excludeTags.join(", ")}` : ""} (subscribed only)
        </p>
      </Card>
      {failures.length ? (
        <div>
          <h2 className="mb-2 font-semibold">Failures</h2>
          <Table head={["Contact", "Reason"]}>
            {failures.map((f, i) => (
              <tr key={i}>
                <Td>{f.name}</Td>
                <Td className="text-red-700">{f.error}</Td>
              </tr>
            ))}
          </Table>
        </div>
      ) : null}
    </div>
  );
}
