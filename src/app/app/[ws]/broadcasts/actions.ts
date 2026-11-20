"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertFeature, LimitError } from "@/lib/billing/entitlements";
import { canManage, requireWorkspace } from "@/lib/auth";
import { audienceSize } from "@/lib/broadcasts";
import { fetchWhatsAppTemplates, templateBody } from "@/lib/channels/whatsapp";
import { secretOf } from "@/lib/crypto";
import { schedule } from "@/lib/jobs";

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("You don't have permission to manage broadcasts.");
  return access;
}

const tagList = z.array(z.string().trim().min(1).max(100)).max(20);

const draftSchema = z.object({
  name: z.string().trim().min(1, "Give the broadcast a name").max(100),
  channelId: z.number().int().positive(),
  includeTags: tagList,
  excludeTags: tagList,
  content: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string().trim().min(1, "Write the message").max(4096) }),
    z.object({ kind: z.literal("flow"), flowId: z.number().int().positive("Choose a flow") }),
    z.object({ kind: z.literal("template"), templateId: z.number().int().positive("Choose a template"), variables: z.array(z.string().trim().max(60)).max(20) }),
  ]),
  /** ISO string, or null to send now. */
  scheduledAt: z.string().datetime({ offset: true }).nullable(),
});

export type BroadcastDraft = z.input<typeof draftSchema>;

async function validate(workspaceId: number, draft: BroadcastDraft) {
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  const d = parsed.data;
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, d.channelId), eq(schema.channels.workspaceId, workspaceId), eq(schema.channels.active, true)));
  if (!channel) return { ok: false as const, error: "Choose a connected channel." };
  if (d.content.kind === "template") {
    if (channel.type !== "whatsapp") return { ok: false as const, error: "Templates are only for WhatsApp." };
    const [tpl] = await db
      .select()
      .from(schema.whatsappTemplates)
      .where(and(eq(schema.whatsappTemplates.id, d.content.templateId), eq(schema.whatsappTemplates.channelId, channel.id)));
    if (!tpl || tpl.status !== "APPROVED") return { ok: false as const, error: "Choose an approved template." };
    if (d.content.variables.length < tpl.paramCount || d.content.variables.slice(0, tpl.paramCount).some((v) => !v))
      return { ok: false as const, error: `Fill all ${tpl.paramCount} template variables.` };
  }
  if (d.content.kind === "flow") {
    const [flow] = await db
      .select({ published: schema.flows.publishedVersion })
      .from(schema.flows)
      .where(and(eq(schema.flows.id, d.content.flowId), eq(schema.flows.workspaceId, workspaceId)));
    if (!flow?.published) return { ok: false as const, error: "Choose a published flow." };
  }
  return { ok: true as const, data: d, channel };
}

/** Recipient count for the current audience settings. */
export async function countAudience(wsId: string, channelId: number, includeTags: string[], excludeTags: string[]) {
  const { workspace } = await requireWorkspace(wsId);
  return audienceSize({ workspaceId: workspace.id, channelId, audience: { includeTags, excludeTags } });
}

export async function createBroadcast(wsId: string, draft: BroadcastDraft): Promise<{ error: string } | undefined> {
  const { workspace, session } = await manager(wsId);
  try {
    await assertFeature(workspace, "broadcasts");
  } catch (e) {
    if (e instanceof LimitError) return { error: e.message };
    throw e;
  }
  const v = await validate(workspace.id, draft);
  if (!v.ok) return { error: v.error };
  const d = v.data;
  const when = d.scheduledAt ? new Date(d.scheduledAt) : new Date();
  if (d.scheduledAt && when.getTime() < Date.now() - 60_000) return { error: "The scheduled time is in the past." };

  const [b] = await db
    .insert(schema.broadcasts)
    .values({
      workspaceId: workspace.id,
      name: d.name,
      channelId: d.channelId,
      audience: { includeTags: d.includeTags, excludeTags: d.excludeTags },
      content: d.content,
      status: "scheduled",
      scheduledAt: when,
      createdByUserId: session.user.id,
    })
    .returning();
  await schedule({ type: "broadcast.send", workspaceId: workspace.id, payload: { broadcastId: b.id }, runAt: when, key: `broadcast:${b.id}` });
  redirect(`/app/${workspace.id}/broadcasts/${b.id}`);
}

export async function cancelBroadcast(wsId: string, broadcastId: number) {
  const { workspace } = await manager(wsId);
  await db
    .update(schema.broadcasts)
    .set({ status: "cancelled", finishedAt: new Date() })
    .where(
      and(
        eq(schema.broadcasts.id, broadcastId),
        eq(schema.broadcasts.workspaceId, workspace.id),
        inArray(schema.broadcasts.status, ["scheduled", "sending"]),
      ),
    );
  revalidatePath(`/app/${workspace.id}/broadcasts/${broadcastId}`);
}

/** Pull the latest message templates from Meta for a WhatsApp channel. */
export async function syncTemplates(wsId: string, channelId: number): Promise<{ error?: string; count?: number }> {
  const { workspace } = await manager(wsId);
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, channelId), eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.type, "whatsapp")));
  if (!channel?.active) return { error: "WhatsApp channel not found." };
  const r = await fetchWhatsAppTemplates(String(channel.config.wabaId ?? ""), secretOf(channel, "accessToken"));
  if (!r.ok) return { error: `Meta: ${r.error}` };

  const now = new Date();
  for (const t of r.data) {
    const { body, paramCount } = templateBody(t.components);
    const values = { status: t.status, category: t.category ?? null, body, paramCount, components: t.components ?? [], syncedAt: now };
    await db
      .insert(schema.whatsappTemplates)
      .values({ channelId: channel.id, name: t.name, language: t.language, ...values })
      .onConflictDoUpdate({ target: [schema.whatsappTemplates.channelId, schema.whatsappTemplates.name, schema.whatsappTemplates.language], set: values });
  }
  revalidatePath(`/app/${workspace.id}/broadcasts`);
  return { count: r.data.length };
}
