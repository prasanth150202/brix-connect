import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { conversationFor } from "./messages";
import { emit } from "./automations";

const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export type WebchatTarget = {
  channel: typeof schema.channels.$inferSelect;
  workspace: typeof schema.workspaces.$inferSelect;
  whitelabel: typeof schema.whitelabels.$inferSelect;
};

/** Look up a live webchat channel by its public key. */
export async function resolveWebchat(key: string): Promise<WebchatTarget | null> {
  if (!/^wc_[A-Za-z0-9_-]{8,40}$/.test(key)) return null;
  const [row] = await db
    .select({ channel: schema.channels, workspace: schema.workspaces, whitelabel: schema.whitelabels })
    .from(schema.channels)
    .innerJoin(schema.workspaces, eq(schema.channels.workspaceId, schema.workspaces.id))
    .innerJoin(schema.whitelabels, eq(schema.workspaces.whitelabelId, schema.whitelabels.id))
    .where(
      and(
        eq(schema.channels.type, "webchat"),
        eq(schema.channels.externalId, key),
        eq(schema.channels.active, true),
        isNull(schema.workspaces.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * The visitor's token lives in the widget's localStorage and is their only credential.
 * We store just its hash as the contact's external id.
 */
export async function findVisitor(target: WebchatTarget, token: unknown) {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const [contact] = await db
    .select()
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.workspaceId, target.workspace.id),
        eq(schema.contacts.channelType, "webchat"),
        eq(schema.contacts.externalId, hashToken(token)),
      ),
    )
    .limit(1);
  if (!contact) return null;
  return { contact, conversation: await conversationFor(contact) };
}

export const newVisitorToken = () => randomBytes(32).toString("base64url");
export const isVisitorToken = (t: unknown): t is string => typeof t === "string" && TOKEN_RE.test(t);

/** Create the contact for a visitor token. Called on their first message, not on page load. */
export async function createVisitor(target: WebchatTarget, token: string) {
  const [contact] = await db
    .insert(schema.contacts)
    .values({
      workspaceId: target.workspace.id,
      channelId: target.channel.id,
      channelType: "webchat",
      externalId: hashToken(token),
      name: `Visitor ${randomBytes(2).toString("hex").toUpperCase()}`,
    })
    .onConflictDoNothing()
    .returning();
  if (!contact) return findVisitor(target, token); // created concurrently
  await emit(target.workspace.id, "contact_created", contact.id);
  return { contact, conversation: await conversationFor(contact) };
}

/** Messages the visitor may see (no internal/system notes). */
export async function visitorMessages(conversationId: number, afterId = 0) {
  const rows = await db
    .select()
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.conversationId, conversationId),
        ne(schema.messages.senderType, "system"),
        gt(schema.messages.id, afterId),
      ),
    )
    .orderBy(asc(schema.messages.id))
    .limit(200);
  return rows.map((m) => ({ id: m.id, direction: m.direction, content: m.content, createdAt: m.createdAt.toISOString() }));
}

export async function inboundCount(conversationId: number, sinceMs?: number): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.conversationId, conversationId),
        eq(schema.messages.direction, "in"),
        sinceMs ? gt(schema.messages.createdAt, new Date(Date.now() - sinceMs)) : undefined,
      ),
    );
  return n;
}
