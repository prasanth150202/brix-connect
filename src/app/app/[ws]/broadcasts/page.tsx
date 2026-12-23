import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateTime } from "@/lib/dates";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, ButtonLink, Card, PageHeader, Table, Td } from "@/components/ui";
import { SyncTemplatesButton } from "./sync-button";

export const metadata: Metadata = { title: "Broadcasts" };

const tone = { draft: "gray", scheduled: "amber", sending: "amber", sent: "green", cancelled: "red" } as const;

export default async function BroadcastsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const rows = await db
    .select({
      b: schema.broadcasts,
      channelName: schema.channels.name,
      channelType: schema.channels.type,
      total: sql<number>`(select count(*)::int from broadcast_recipients r where r.broadcast_id = ${schema.broadcasts.id})`,
      sent: sql<number>`(select count(*)::int from broadcast_recipients r where r.broadcast_id = ${schema.broadcasts.id} and r.status = 'sent')`,
    })
    .from(schema.broadcasts)
    .innerJoin(schema.channels, eq(schema.broadcasts.channelId, schema.channels.id))
    .where(eq(schema.broadcasts.workspaceId, workspace.id))
    .orderBy(desc(schema.broadcasts.createdAt))
    .limit(100);

  const waChannels = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.type, "whatsapp"), eq(schema.channels.active, true)));
  const templateCounts = waChannels.length
    ? await db
        .select({ channelId: schema.whatsappTemplates.channelId, n: sql<number>`count(*)::int`, approved: sql<number>`count(*) filter (where status = 'APPROVED')::int` })
        .from(schema.whatsappTemplates)
        .where(inArray(schema.whatsappTemplates.channelId, waChannels.map((c) => c.id)))
        .groupBy(schema.whatsappTemplates.channelId)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Broadcasts"
        description="Send a message, template or flow to a group of contacts, now or at a set time."
        actions={canManage(role) ? <ButtonLink href={`/app/${wsId}/broadcasts/new`}>New broadcast</ButtonLink> : null}
      />
      <Table head={["Name", "Channel", "Status", "Sent", "When"]} empty={rows.length ? undefined : "No broadcasts yet."}>
        {rows.map(({ b, channelName, channelType, total, sent }) => (
          <tr key={b.id}>
            <Td className="font-medium">
              <Link href={`/app/${wsId}/broadcasts/${b.id}`} className="hover:text-brand hover:underline">
                {b.name}
              </Link>
            </Td>
            <Td>
              {channelName} <Badge>{channelType}</Badge>
            </Td>
            <Td>
              <Badge tone={tone[b.status]}>{b.status}</Badge>
            </Td>
            <Td>{b.status === "scheduled" ? "—" : `${sent} / ${total}`}</Td>
            <Td className="text-muted">{formatDateTime(b.scheduledAt ?? b.createdAt, workspace.timezone)}</Td>
          </tr>
        ))}
      </Table>

      {waChannels.length ? (
        <Card>
          <h2 className="font-semibold">WhatsApp templates</h2>
          <p className="mt-1 text-sm text-muted">
            WhatsApp only delivers free-form messages within 24 hours of a contact&apos;s last message. To reach anyone else, send a
            template approved by Meta. Create templates in WhatsApp Manager, then sync them here.
          </p>
          <ul className="mt-3 divide-y divide-border">
            {waChannels.map((c) => {
              const t = templateCounts.find((x) => x.channelId === c.id);
              return (
                <li key={c.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span>
                    {c.name}{" "}
                    <span className="text-muted">
                      · {t ? `${t.approved} approved of ${t.n}` : "not synced yet"}
                    </span>
                  </span>
                  {canManage(role) ? <SyncTemplatesButton wsId={wsId} channelId={c.id} /> : null}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
