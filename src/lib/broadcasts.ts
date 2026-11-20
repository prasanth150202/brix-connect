import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { readField } from "./contacts";
import { renderTemplate } from "./channels/whatsapp";
import { startFlowById } from "./engine";
import { conversationFor, sendOutbound } from "./messages";
import { getEntitlements } from "./billing/entitlements";

type Broadcast = typeof schema.broadcasts.$inferSelect;
type Contact = typeof schema.contacts.$inferSelect;

const BATCH = 50;
const PAUSE_MS = 60; // ~16 messages/second, well under WhatsApp's default throughput

/** Contacts on the broadcast's channel who are subscribed and match the tag filters. */
export function audienceWhere(b: Pick<Broadcast, "workspaceId" | "channelId" | "audience">) {
  const hasTag = (names: string[]) =>
    sql`exists (select 1 from ${schema.contactTags} join ${schema.tags} on ${schema.tags.id} = ${schema.contactTags.tagId} where ${schema.contactTags.contactId} = ${schema.contacts.id} and ${inArray(schema.tags.name, names)})`;
  return and(
    eq(schema.contacts.workspaceId, b.workspaceId),
    eq(schema.contacts.channelId, b.channelId),
    eq(schema.contacts.subscribed, true),
    b.audience.includeTags.length ? hasTag(b.audience.includeTags) : undefined,
    b.audience.excludeTags.length ? sql`not ${hasTag(b.audience.excludeTags)}` : undefined,
  );
}

export async function audienceSize(b: Pick<Broadcast, "workspaceId" | "channelId" | "audience">): Promise<number> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.contacts).where(audienceWhere(b));
  return n;
}

const interpolate = (contact: Contact, text: string) =>
  text.replace(/\{\{\s*([^{}]{1,60}?)\s*\}\}/g, (_, f: string) => readField(contact, f));

/** Job handler: send a broadcast. Safe to retry; each recipient is sent at most once. */
export async function runBroadcast(broadcastId: number) {
  const [b] = await db.select().from(schema.broadcasts).where(eq(schema.broadcasts.id, broadcastId));
  if (!b || (b.status !== "scheduled" && b.status !== "sending")) return;
  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, b.workspaceId));
  if (!workspace?.active || workspace.deletedAt) return;
  const ent = await getEntitlements(workspace);
  if (!ent.ok || !ent.features.broadcasts) {
    await db.update(schema.broadcasts).set({ status: "cancelled", finishedAt: new Date() }).where(eq(schema.broadcasts.id, b.id));
    return;
  }

  if (b.status === "scheduled") {
    await db.update(schema.broadcasts).set({ status: "sending", startedAt: new Date() }).where(eq(schema.broadcasts.id, b.id));
    // Freeze the audience at send time.
    await db.execute(sql`
      insert into broadcast_recipients (broadcast_id, contact_id)
      select ${b.id}, ${schema.contacts.id} from ${schema.contacts} where ${audienceWhere(b)}
      on conflict do nothing`);
  }

  let template: typeof schema.whatsappTemplates.$inferSelect | undefined;
  if (b.content.kind === "template") {
    [template] = await db.select().from(schema.whatsappTemplates).where(eq(schema.whatsappTemplates.id, b.content.templateId));
  }

  for (;;) {
    // Stop promptly if the broadcast was cancelled mid-way.
    const [current] = await db.select({ status: schema.broadcasts.status }).from(schema.broadcasts).where(eq(schema.broadcasts.id, b.id));
    if (current?.status !== "sending") return;

    const batch = await db
      .select({ contact: schema.contacts })
      .from(schema.broadcastRecipients)
      .innerJoin(schema.contacts, eq(schema.broadcastRecipients.contactId, schema.contacts.id))
      .where(and(eq(schema.broadcastRecipients.broadcastId, b.id), eq(schema.broadcastRecipients.status, "pending")))
      .limit(BATCH);
    if (batch.length === 0) break;

    for (const { contact } of batch) {
      const result = await sendToContact(b, workspace, contact, template);
      await db
        .update(schema.broadcastRecipients)
        .set({ status: result.status, messageId: result.messageId ?? null, error: result.error ?? null })
        .where(and(eq(schema.broadcastRecipients.broadcastId, b.id), eq(schema.broadcastRecipients.contactId, contact.id)));
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  }
  await db.update(schema.broadcasts).set({ status: "sent", finishedAt: new Date() }).where(eq(schema.broadcasts.id, b.id));
}

async function sendToContact(
  b: Broadcast,
  workspace: typeof schema.workspaces.$inferSelect,
  contact: Contact,
  template: typeof schema.whatsappTemplates.$inferSelect | undefined,
): Promise<{ status: "sent" | "failed" | "skipped"; messageId?: number; error?: string }> {
  if (!contact.subscribed) return { status: "skipped", error: "Unsubscribed" };
  const conversation = await conversationFor(contact);
  const c = b.content;

  if (c.kind === "flow") {
    const ok = await startFlowById({ workspace, contact, conversation, flowId: c.flowId });
    return ok ? { status: "sent" } : { status: "failed", error: "Flow isn't published" };
  }

  let msg;
  if (c.kind === "template") {
    if (!template) return { status: "failed", error: "Template no longer exists" };
    const params = c.variables.map((field) => readField(contact, field) || "-");
    msg = await sendOutbound(
      conversation,
      {
        type: "template",
        text: renderTemplate(template.body, params),
        raw: { template: { name: template.name, language: template.language, params } },
      },
      { type: "bot" },
    );
  } else {
    msg = await sendOutbound(conversation, { type: "text", text: interpolate(contact, c.text) }, { type: "bot" });
  }
  return msg.status === "failed" ? { status: "failed", messageId: msg.id, error: msg.error ?? "Failed" } : { status: "sent", messageId: msg.id };
}

/** Delivery funnel for the broadcast report. */
export async function broadcastStats(broadcastId: number) {
  const [row] = await db.execute<{
    total: number;
    pending: number;
    sent: number;
    failed: number;
    skipped: number;
    delivered: number;
    read: number;
  }>(sql`
    select
      count(*)::int as total,
      count(*) filter (where r.status = 'pending')::int as pending,
      count(*) filter (where r.status = 'sent')::int as sent,
      count(*) filter (where r.status = 'failed' or m.status = 'failed')::int as failed,
      count(*) filter (where r.status = 'skipped')::int as skipped,
      count(*) filter (where m.status in ('delivered', 'read'))::int as delivered,
      count(*) filter (where m.status = 'read')::int as read
    from broadcast_recipients r
    left join messages m on m.id = r.message_id
    where r.broadcast_id = ${broadcastId}`);
  return row;
}
