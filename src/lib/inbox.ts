import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { tagNames } from "./contacts";

export type InboxFilter = "open" | "mine" | "human" | "archived";

export async function listConversations(workspaceId: number, filter: InboxFilter, userId: number) {
  const where = [eq(schema.conversations.workspaceId, workspaceId), isNotNull(schema.conversations.lastMessageAt)];
  if (filter === "archived") where.push(eq(schema.conversations.status, "archived"));
  else where.push(eq(schema.conversations.status, "open"));
  if (filter === "mine") where.push(eq(schema.conversations.assignedUserId, userId));
  if (filter === "human") where.push(eq(schema.conversations.mode, "human"));

  const rows = await db
    .select({
      id: schema.conversations.id,
      status: schema.conversations.status,
      mode: schema.conversations.mode,
      unread: schema.conversations.unreadCount,
      preview: schema.conversations.lastMessagePreview,
      lastMessageAt: schema.conversations.lastMessageAt,
      assignedUserId: schema.conversations.assignedUserId,
      contactName: schema.contacts.name,
      channel: schema.contacts.channelType,
    })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(...where))
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(100);
  return rows.map((r) => ({ ...r, lastMessageAt: r.lastMessageAt?.toISOString() ?? null }));
}

export type ConversationSummary = Awaited<ReturnType<typeof listConversations>>[number];

export async function conversationDetail(workspaceId: number, conversationId: number, beforeId?: number) {
  const [row] = await db
    .select({ conversation: schema.conversations, contact: schema.contacts })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.workspaceId, workspaceId)));
  if (!row) return null;

  const msgs = await db
    .select({ message: schema.messages, senderName: schema.users.name })
    .from(schema.messages)
    .leftJoin(schema.users, eq(schema.messages.senderUserId, schema.users.id))
    .where(and(eq(schema.messages.conversationId, conversationId), beforeId ? lt(schema.messages.id, beforeId) : undefined))
    .orderBy(desc(schema.messages.id))
    .limit(100);

  const { conversation: c, contact } = row;
  return {
    conversation: {
      id: c.id,
      status: c.status,
      mode: c.mode,
      assignedUserId: c.assignedUserId,
    },
    contact: {
      id: contact.id,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      channel: contact.channelType,
      subscribed: contact.subscribed,
      fields: contact.fields,
      createdAt: contact.createdAt.toISOString(),
      tags: await tagNames(contact.id),
    },
    messages: msgs
      .reverse()
      .map(({ message: m, senderName }) => ({
        id: m.id,
        direction: m.direction,
        senderType: m.senderType,
        senderName: senderName ?? null,
        content: m.content,
        status: m.status,
        error: m.error,
        createdAt: m.createdAt.toISOString(),
      })),
  };
}

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof conversationDetail>>>;

/** People who can be assigned a conversation, and flows that can be sent from the inbox. */
export async function inboxOptions(workspaceId: number) {
  const [members, flows] = await Promise.all([
    db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.workspaceMembers)
      .innerJoin(schema.users, eq(schema.workspaceMembers.userId, schema.users.id))
      .where(eq(schema.workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(schema.users.name)),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(
        and(
          eq(schema.flows.workspaceId, workspaceId),
          eq(schema.flows.inInbox, true),
          isNull(schema.flows.deletedAt),
          sql`${schema.flows.published} is not null`,
        ),
      )
      .orderBy(asc(schema.flows.name)),
  ]);
  return { members, flows };
}
