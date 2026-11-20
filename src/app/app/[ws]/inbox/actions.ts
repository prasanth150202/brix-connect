"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireWorkspace } from "@/lib/auth";
import { addTag, removeTag, writeField } from "@/lib/contacts";
import { startFlowById } from "@/lib/engine";
import { sendOutbound } from "@/lib/messages";
import { publish } from "@/lib/realtime";
import { emit } from "@/lib/automations";

type Result = { ok: true } | { ok: false; error: string };

/** Load a conversation the current user may act on. */
async function load(wsId: string, conversationId: number) {
  const access = await requireWorkspace(wsId);
  if (access.role === "viewer") throw new Error("Read-only access");
  const [row] = await db
    .select({ conversation: schema.conversations, contact: schema.contacts })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.workspaceId, access.workspace.id)));
  if (!row) throw new Error("Conversation not found");
  return { ...access, ...row };
}

async function update(workspaceId: number, conversationId: number, set: Partial<typeof schema.conversations.$inferInsert>) {
  await db.update(schema.conversations).set(set).where(eq(schema.conversations.id, conversationId));
  await publish(workspaceId, { type: "conversation", conversationId });
}

export async function sendReply(wsId: string, conversationId: number, text: string): Promise<Result> {
  const body = z.string().trim().min(1).max(4096).safeParse(text);
  if (!body.success) return { ok: false, error: "Message is empty or too long." };
  const { workspace, conversation, session } = await load(wsId, conversationId);
  // An agent replying takes the conversation over from the bot.
  if (conversation.mode === "bot" || conversation.assignedUserId === null) {
    await update(workspace.id, conversation.id, { mode: "human", assignedUserId: conversation.assignedUserId ?? session.user.id });
    await db.delete(schema.contactFlowState).where(eq(schema.contactFlowState.contactId, conversation.contactId));
  }
  const msg = await sendOutbound({ ...conversation, mode: "human" }, { type: "text", text: body.data }, { type: "agent", userId: session.user.id });
  const [stored] = await db.select({ status: schema.messages.status, error: schema.messages.error }).from(schema.messages).where(eq(schema.messages.id, msg.id));
  return stored.status === "failed" ? { ok: false, error: stored.error ?? "Delivery failed" } : { ok: true };
}

export async function setMode(wsId: string, conversationId: number, mode: "bot" | "human"): Promise<Result> {
  const { workspace, conversation, session } = await load(wsId, conversationId);
  await update(workspace.id, conversation.id, { mode });
  if (mode === "human" && conversation.mode !== "human") await emit(workspace.id, "handed_over", conversation.contactId);
  await sendOutbound(
    conversation,
    { type: "event", text: mode === "bot" ? `${session.user.name || session.user.email} handed the chat back to the bot` : `${session.user.name || session.user.email} took over the chat` },
    { type: "system" },
  );
  return { ok: true };
}

export async function setStatus(wsId: string, conversationId: number, status: "open" | "archived"): Promise<Result> {
  const { workspace, conversation } = await load(wsId, conversationId);
  await update(workspace.id, conversation.id, { status, unreadCount: 0 });
  if (status === "archived" && conversation.status !== "archived") await emit(workspace.id, "conversation_archived", conversation.contactId);
  return { ok: true };
}

export async function assign(wsId: string, conversationId: number, userId: number | null): Promise<Result> {
  const { workspace, conversation } = await load(wsId, conversationId);
  if (userId !== null) {
    const [member] = await db
      .select()
      .from(schema.workspaceMembers)
      .where(and(eq(schema.workspaceMembers.workspaceId, workspace.id), eq(schema.workspaceMembers.userId, userId)));
    if (!member) return { ok: false, error: "That person isn't a member of this account." };
  }
  await update(workspace.id, conversation.id, { assignedUserId: userId });
  return { ok: true };
}

export async function markRead(wsId: string, conversationId: number): Promise<Result> {
  const { workspace, conversation } = await load(wsId, conversationId);
  if (conversation.unreadCount > 0) await update(workspace.id, conversation.id, { unreadCount: 0 });
  return { ok: true };
}

export async function sendFlow(wsId: string, conversationId: number, flowId: number): Promise<Result> {
  const { workspace, conversation, contact } = await load(wsId, conversationId);
  // Sending a flow hands the conversation back to the bot.
  await update(workspace.id, conversation.id, { mode: "bot" });
  const ok = await startFlowById({ workspace, contact, conversation: { ...conversation, mode: "bot" }, flowId });
  return ok ? { ok: true } : { ok: false, error: "That flow isn't published." };
}

export async function addContactTag(wsId: string, conversationId: number, tag: string): Promise<Result> {
  const name = z.string().trim().min(1).max(100).safeParse(tag);
  if (!name.success) return { ok: false, error: "Enter a tag name." };
  const { workspace, conversation, contact } = await load(wsId, conversationId);
  await addTag(contact, name.data);
  await publish(workspace.id, { type: "conversation", conversationId: conversation.id });
  return { ok: true };
}

export async function removeContactTag(wsId: string, conversationId: number, tag: string): Promise<Result> {
  const { workspace, conversation, contact } = await load(wsId, conversationId);
  await removeTag(contact, tag);
  await publish(workspace.id, { type: "conversation", conversationId: conversation.id });
  return { ok: true };
}

export async function setContactField(wsId: string, conversationId: number, field: string, value: string): Promise<Result> {
  const f = z.string().trim().min(1).max(60).safeParse(field);
  if (!f.success) return { ok: false, error: "Enter a field name." };
  const { workspace, conversation, contact } = await load(wsId, conversationId);
  await writeField(contact, f.data, value.trim() ? value.trim().slice(0, 1000) : null);
  await publish(workspace.id, { type: "conversation", conversationId: conversation.id });
  return { ok: true };
}
