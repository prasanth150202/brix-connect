import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { publish } from "./realtime";
import { deliver } from "./channels";
import { contactJson, dispatchWebhook, hasWebhookFor } from "./webhooks";

export type Contact = typeof schema.contacts.$inferSelect;
export type Conversation = typeof schema.conversations.$inferSelect;
export type Channel = typeof schema.channels.$inferSelect;
export type MessageContent = schema.MessageContent;

export function previewOf(c: MessageContent): string {
  if (c.text) return c.text.slice(0, 140);
  if (c.caption) return c.caption.slice(0, 140);
  return `[${c.type}]`;
}

/** Find or create the conversation for a contact. */
export async function conversationFor(contact: Contact): Promise<Conversation> {
  const [existing] = await db
    .select()
    .from(schema.conversations)
    .where(eq(schema.conversations.contactId, contact.id))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(schema.conversations)
    .values({ workspaceId: contact.workspaceId, contactId: contact.id })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [raced] = await db.select().from(schema.conversations).where(eq(schema.conversations.contactId, contact.id));
  return raced;
}

/** Store a message from the contact and reopen/bump the conversation. */
export async function recordInbound(conversation: Conversation, content: MessageContent, channelMessageId?: string) {
  const [msg] = await db
    .insert(schema.messages)
    .values({
      workspaceId: conversation.workspaceId,
      conversationId: conversation.id,
      direction: "in",
      senderType: "contact",
      content,
      channelMessageId: channelMessageId ?? null,
      status: "received",
    })
    .returning();
  await db
    .update(schema.conversations)
    .set({
      status: "open",
      unreadCount: sql`${schema.conversations.unreadCount} + 1`,
      lastMessagePreview: previewOf(content),
      lastMessageAt: msg.createdAt,
    })
    .where(eq(schema.conversations.id, conversation.id));
  await db
    .update(schema.contacts)
    .set({ lastInteractionAt: msg.createdAt })
    .where(eq(schema.contacts.id, conversation.contactId));
  await publish(conversation.workspaceId, { type: "message", conversationId: conversation.id, messageId: msg.id });
  if (content.type !== "event" && (await hasWebhookFor(conversation.workspaceId, "message.received"))) {
    const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, conversation.contactId));
    await dispatchWebhook(conversation.workspaceId, "message.received", {
      contact: contactJson(contact),
      message: { id: msg.id, type: content.type, text: content.text ?? content.caption ?? null, created_at: msg.createdAt.toISOString() },
    });
  }
  return msg;
}

/** Store an outgoing message (bot, agent or system) and send it on the contact's channel. */
export async function sendOutbound(
  conversation: Conversation,
  content: MessageContent,
  sender: { type: "bot" | "agent" | "system"; userId?: number },
) {
  const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, conversation.contactId));
  const channel = contact.channelId
    ? (await db.select().from(schema.channels).where(eq(schema.channels.id, contact.channelId)))[0]
    : undefined;

  const [msg] = await db
    .insert(schema.messages)
    .values({
      workspaceId: conversation.workspaceId,
      conversationId: conversation.id,
      direction: "out",
      senderType: sender.type,
      senderUserId: sender.userId ?? null,
      content,
      status: sender.type === "system" ? "internal" : "queued",
    })
    .returning();

  if (sender.type !== "system") {
    const result = channel
      ? await deliver(channel, contact, content)
      : ({ ok: false, error: "Contact has no channel" } as const);
    await db
      .update(schema.messages)
      .set(
        result.ok
          ? { status: "sent", channelMessageId: result.channelMessageId ?? null }
          : { status: "failed", error: result.error.slice(0, 500) },
      )
      .where(eq(schema.messages.id, msg.id));
  }

  await db
    .update(schema.conversations)
    .set({ lastMessagePreview: previewOf(content), lastMessageAt: msg.createdAt })
    .where(and(eq(schema.conversations.id, conversation.id)));
  await publish(conversation.workspaceId, { type: "message", conversationId: conversation.id, messageId: msg.id });
  // Return the row as it is after delivery (status sent/failed, provider id).
  const [final] = await db.select().from(schema.messages).where(eq(schema.messages.id, msg.id));
  return final;
}
