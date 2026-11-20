"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { assertDeliverableUrl, deliverWebhook, WEBHOOK_EVENTS } from "@/lib/webhooks";

export type HookState = { error?: string; secret?: string } | undefined;

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("Only owners and admins can manage webhooks.");
  return access;
}

export async function createWebhook(wsId: string, _: HookState, form: FormData): Promise<HookState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({
      url: z.url().max(500),
      events: z.array(z.enum(WEBHOOK_EVENTS.map((e) => e.id) as [schema.WebhookEvent, ...schema.WebhookEvent[]])).min(1, "Pick at least one event"),
    })
    .safeParse({ url: String(form.get("url") ?? "").trim(), events: form.getAll("events") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    await assertDeliverableUrl(parsed.data.url);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "That URL can't receive webhooks" };
  }
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  await db.insert(schema.webhookEndpoints).values({
    workspaceId: workspace.id,
    url: parsed.data.url,
    secret: encrypt(secret),
    events: parsed.data.events,
  });
  revalidatePath(`/app/${workspace.id}/developers`);
  // Shown once; only the encrypted copy is stored.
  return { secret };
}

export async function deleteWebhook(wsId: string, id: number) {
  const { workspace } = await manager(wsId);
  await db.delete(schema.webhookEndpoints).where(and(eq(schema.webhookEndpoints.id, id), eq(schema.webhookEndpoints.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/developers`);
}

export async function toggleWebhook(wsId: string, id: number, active: boolean) {
  const { workspace } = await manager(wsId);
  await db
    .update(schema.webhookEndpoints)
    .set({ active })
    .where(and(eq(schema.webhookEndpoints.id, id), eq(schema.webhookEndpoints.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/developers`);
}

/** Send a "ping" right now and report what the endpoint answered. */
export async function testWebhook(wsId: string, id: number): Promise<string> {
  const { workspace } = await manager(wsId);
  const [ep] = await db
    .select()
    .from(schema.webhookEndpoints)
    .where(and(eq(schema.webhookEndpoints.id, id), eq(schema.webhookEndpoints.workspaceId, workspace.id)));
  if (!ep) return "Not found";
  try {
    await deliverWebhook({
      endpointId: ep.id,
      body: { id: randomUUID(), event: "ping", created_at: new Date().toISOString(), workspace_id: workspace.id, data: {} },
    });
    revalidatePath(`/app/${workspace.id}/developers`);
    return "Delivered (2xx)";
  } catch (e) {
    revalidatePath(`/app/${workspace.id}/developers`);
    return `Failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}
