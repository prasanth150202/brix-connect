import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { NormalizedEvent } from "./channels/types";
import { privateReply, replyToComment } from "./channels/meta";
import { getEntitlements } from "./billing/entitlements";
import { secretOf } from "./crypto";

type Channel = typeof schema.channels.$inferSelect;
type Workspace = typeof schema.workspaces.$inferSelect;
type CommentEvent = Extract<NormalizedEvent, { kind: "comment" }>;

/** First active automation on this channel whose post and keyword filters match. */
export async function matchingAutomation(channel: Channel, c: CommentEvent) {
  const rules = await db
    .select()
    .from(schema.commentAutomations)
    .where(and(eq(schema.commentAutomations.channelId, channel.id), eq(schema.commentAutomations.active, true)))
    .orderBy(asc(schema.commentAutomations.id));
  const text = c.text.toLowerCase();
  return (
    rules.find(
      (r) =>
        (!r.postId || r.postId === c.postId) &&
        (r.keywords.length === 0 || r.keywords.some((k) => k.trim() && text.includes(k.trim().toLowerCase()))),
    ) ?? null
  );
}

/** Job-worker handler for a new comment: public and/or private reply. Throws on API errors (retried). */
export async function handleComment(channel: Channel, workspace: Workspace, c: CommentEvent) {
  if (channel.type !== "messenger" && channel.type !== "instagram") return;
  // Same gates as the bot: replies are public, so a paused account, a plan without
  // automations, or a workspace in dev mode must stay silent. Dev mode has no tester
  // contact to check on a comment, so it stays silent entirely.
  if (!workspace.active || workspace.deletedAt || workspace.devMode) return;
  const ent = await getEntitlements(workspace);
  if (!ent.ok || !ent.features.automations) return;
  const rule = await matchingAutomation(channel, c);
  if (!rule) return;
  const token = secretOf(channel, "pageAccessToken");
  const pageId = channel.type === "instagram" ? String(channel.config.pageId) : channel.externalId!;
  const name = c.fromName.split(" ")[0] ?? "";
  const fill = (t: string) => t.replace(/\{\{\s*name\s*\}\}/g, name);

  if (rule.publicReplies.length) {
    const pick = rule.publicReplies[Math.floor(Math.random() * rule.publicReplies.length)];
    const r = await replyToComment(channel.type, c.commentId, token, fill(pick));
    if (!r.ok) throw new Error(`Public reply failed: ${r.error}`);
  }
  if (rule.privateReply.trim()) {
    const r = await privateReply(pageId, token, c.commentId, fill(rule.privateReply));
    // A comment can only get one private reply; Meta rejects repeats, which isn't worth retrying.
    if (!r.ok && !/already|only one/i.test(r.error)) throw new Error(`Private reply failed: ${r.error}`);
  }
  await db
    .update(schema.commentAutomations)
    .set({ triggered: sql`${schema.commentAutomations.triggered} + 1` })
    .where(eq(schema.commentAutomations.id, rule.id));
}
