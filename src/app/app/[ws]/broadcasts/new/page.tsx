import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { BUILTIN_FIELDS } from "@/lib/flows/types";
import { PageHeader } from "@/components/ui";
import { BroadcastComposer } from "./composer";

export const metadata: Metadata = { title: "New broadcast" };

export default async function NewBroadcastPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  if (!canManage(role)) redirect(`/app/${workspace.id}/broadcasts`);

  const channels = await db
    .select({ id: schema.channels.id, name: schema.channels.name, type: schema.channels.type })
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.active, true), ne(schema.channels.type, "webchat")));
  const [tags, fields, flows, templates] = await Promise.all([
    db.select({ name: schema.tags.name }).from(schema.tags).where(eq(schema.tags.workspaceId, workspace.id)).orderBy(asc(schema.tags.name)),
    db.select({ name: schema.customFields.name }).from(schema.customFields).where(eq(schema.customFields.workspaceId, workspace.id)),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt), sql`${schema.flows.published} is not null`))
      .orderBy(asc(schema.flows.name)),
    channels.length
      ? db
          .select({
            id: schema.whatsappTemplates.id,
            channelId: schema.whatsappTemplates.channelId,
            name: schema.whatsappTemplates.name,
            language: schema.whatsappTemplates.language,
            body: schema.whatsappTemplates.body,
            paramCount: schema.whatsappTemplates.paramCount,
          })
          .from(schema.whatsappTemplates)
          .where(and(inArray(schema.whatsappTemplates.channelId, channels.map((c) => c.id)), eq(schema.whatsappTemplates.status, "APPROVED")))
          .orderBy(asc(schema.whatsappTemplates.name))
      : Promise.resolve([]),
  ]);

  return (
    <div className="max-w-3xl">
      <PageHeader title="New broadcast" />
      {channels.length === 0 ? (
        <p className="text-sm text-muted">Connect WhatsApp, Messenger, Instagram or Telegram in Channels first.</p>
      ) : (
        <BroadcastComposer
          wsId={String(workspace.id)}
          channels={channels}
          tags={tags.map((t) => t.name)}
          fields={[...BUILTIN_FIELDS, ...fields.map((f) => f.name)]}
          flows={flows}
          templates={templates}
        />
      )}
    </div>
  );
}
