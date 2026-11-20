"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";

export type CommentState = { error?: string; saved?: boolean } | undefined;

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("Only owners and admins can manage automations.");
  return access;
}

async function socialChannel(workspaceId: number, channelId: number) {
  const [c] = await db
    .select()
    .from(schema.channels)
    .where(
      and(
        eq(schema.channels.id, channelId),
        eq(schema.channels.workspaceId, workspaceId),
        inArray(schema.channels.type, ["messenger", "instagram"]),
      ),
    );
  return c ?? null;
}

const lines = (v: string) =>
  v
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export async function createCommentAutomation(wsId: string, _: CommentState, form: FormData): Promise<CommentState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Name the automation").max(80),
      channelId: z.coerce.number().int().positive(),
      postId: z.string().trim().max(100),
      keywords: z.string().max(1000),
      publicReplies: z.string().max(5000),
      privateReply: z.string().trim().max(1000),
    })
    .safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const channel = await socialChannel(workspace.id, d.channelId);
  if (!channel) return { error: "Choose a Facebook or Instagram channel." };
  const publicReplies = lines(d.publicReplies).slice(0, 10);
  if (!publicReplies.length && !d.privateReply) return { error: "Add a public reply, a private reply, or both." };
  await db.insert(schema.commentAutomations).values({
    workspaceId: workspace.id,
    channelId: channel.id,
    name: d.name,
    postId: d.postId,
    keywords: d.keywords
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 30),
    publicReplies,
    privateReply: d.privateReply,
  });
  revalidatePath(`/app/${workspace.id}/comments`);
  return { saved: true };
}

export async function toggleCommentAutomation(wsId: string, id: number, active: boolean) {
  const { workspace } = await manager(wsId);
  await db
    .update(schema.commentAutomations)
    .set({ active })
    .where(and(eq(schema.commentAutomations.id, id), eq(schema.commentAutomations.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/comments`);
}

export async function deleteCommentAutomation(wsId: string, id: number) {
  const { workspace } = await manager(wsId);
  await db
    .delete(schema.commentAutomations)
    .where(and(eq(schema.commentAutomations.id, id), eq(schema.commentAutomations.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/comments`);
}

/** Instagram: flows to start when someone replies to, or mentions us in, a story. */
export async function saveStoryFlows(wsId: string, channelId: number, form: FormData) {
  const { workspace } = await manager(wsId);
  const channel = await socialChannel(workspace.id, channelId);
  if (!channel || channel.type !== "instagram") return;
  const ids = await db
    .select({ id: schema.flows.id })
    .from(schema.flows)
    .where(eq(schema.flows.workspaceId, workspace.id));
  const own = (v: FormDataEntryValue | null) => {
    const n = Number(v);
    return ids.some((f) => f.id === n) ? n : null;
  };
  await db
    .update(schema.channels)
    .set({ config: { ...channel.config, storyReplyFlowId: own(form.get("storyReplyFlowId")), storyMentionFlowId: own(form.get("storyMentionFlowId")) } })
    .where(eq(schema.channels.id, channel.id));
  revalidatePath(`/app/${workspace.id}/comments`);
}
