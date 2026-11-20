"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { newCode } from "@/lib/entry-points";

export type EpState = { error?: string; saved?: boolean } | undefined;

export async function createEntryPoint(wsId: string, _: EpState, form: FormData): Promise<EpState> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "Only owners and admins can create links." };
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Name the link").max(80),
      channelId: z.coerce.number().int().positive("Choose a channel"),
      flowId: z.coerce.number().int().min(0),
      tag: z.string().trim().max(100),
      prefill: z.string().trim().max(200),
    })
    .safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, d.channelId), eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.active, true)));
  if (!channel) return { error: "Choose a connected channel." };
  if (d.flowId) {
    const [flow] = await db
      .select({ id: schema.flows.id })
      .from(schema.flows)
      .where(and(eq(schema.flows.id, d.flowId), eq(schema.flows.workspaceId, workspace.id)));
    if (!flow) return { error: "Unknown flow." };
  }
  await db.insert(schema.entryPoints).values({
    workspaceId: workspace.id,
    name: d.name,
    code: newCode(),
    channelId: channel.id,
    flowId: d.flowId || null,
    tag: d.tag,
    prefill: d.prefill,
  });
  revalidatePath(`/app/${workspace.id}/entry-points`);
  return { saved: true };
}

export async function deleteEntryPoint(wsId: string, id: number) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return;
  await db.delete(schema.entryPoints).where(and(eq(schema.entryPoints.id, id), eq(schema.entryPoints.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/entry-points`);
}
