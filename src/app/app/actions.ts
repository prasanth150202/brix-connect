"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, getAdminRecord, requireSession, requireWorkspace } from "@/lib/auth";
import { createWorkspace, newApiKey } from "@/lib/workspaces";
import { isHexColor } from "@/lib/brand";

export type FormState = { error?: string; saved?: boolean } | undefined;

export async function createWorkspaceAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (session.whitelabel.onlyAdminsCreateWorkspaces && !(await getAdminRecord(session))) {
    return { error: "Only administrators can create bot accounts here." };
  }
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { error: "Give the account a name." };
  const tz = String(form.get("timezone") ?? "UTC");
  const ws = await createWorkspace({
    whitelabelId: session.whitelabel.id,
    ownerUserId: session.user.id,
    name,
    timezone: isValidTimezone(tz) ? tz : "UTC",
  });
  redirect(`/app/${ws.id}`);
}

const settingsSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  timezone: z.string().refine(isValidTimezone, "Unknown timezone"),
  country: z.string().trim().max(2).optional(),
  brandColor: z.string().optional().refine((v) => !v || isHexColor(v), "Use a hex color like #1e3a8a"),
  devMode: z.boolean(),
  welcomeFlowId: z.coerce.number().int().positive().nullable(),
  fallbackFlowId: z.coerce.number().int().positive().nullable(),
});

/** Only accept flow ids that belong to this workspace. */
async function ownFlowId(workspaceId: number, id: number | null): Promise<number | null> {
  if (!id) return null;
  const [f] = await db
    .select({ id: schema.flows.id })
    .from(schema.flows)
    .where(and(eq(schema.flows.id, id), eq(schema.flows.workspaceId, workspaceId), isNull(schema.flows.deletedAt)));
  return f?.id ?? null;
}

export async function updateWorkspaceSettings(wsId: string, _: FormState, form: FormData): Promise<FormState> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "You don't have permission to change settings." };
  const parsed = settingsSchema.safeParse({
    name: form.get("name"),
    timezone: form.get("timezone"),
    country: (form.get("country") as string) || undefined,
    brandColor: (form.get("brandColor") as string) || undefined,
    devMode: form.get("devMode") === "on",
    welcomeFlowId: form.get("welcomeFlowId") || null,
    fallbackFlowId: form.get("fallbackFlowId") || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await db
    .update(schema.workspaces)
    .set({
      name: parsed.data.name,
      timezone: parsed.data.timezone,
      country: parsed.data.country?.toUpperCase() || null,
      brandColor: parsed.data.brandColor || null,
      devMode: parsed.data.devMode,
      welcomeFlowId: await ownFlowId(workspace.id, parsed.data.welcomeFlowId),
      fallbackFlowId: await ownFlowId(workspace.id, parsed.data.fallbackFlowId),
    })
    .where(eq(schema.workspaces.id, workspace.id));
  revalidatePath(`/app/${workspace.id}`, "layout");
  return { saved: true };
}

export async function updateWebchatGreeting(wsId: string, channelId: number, form: FormData) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return;
  const greeting = String(form.get("greeting") ?? "").trim().slice(0, 500);
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, channelId), eq(schema.channels.workspaceId, workspace.id)));
  if (!channel) return;
  await db
    .update(schema.channels)
    .set({ config: { ...channel.config, greeting } })
    .where(eq(schema.channels.id, channel.id));
  revalidatePath(`/app/${workspace.id}/settings`);
}

export async function regenerateApiKey(wsId: string) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return;
  await db.update(schema.workspaces).set({ apiKey: newApiKey() }).where(eq(schema.workspaces.id, workspace.id));
  revalidatePath(`/app/${workspace.id}/settings`);
}

export async function deleteWorkspace(wsId: string) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (role !== "owner") return;
  await db.update(schema.workspaces).set({ deletedAt: new Date() }).where(eq(schema.workspaces.id, workspace.id));
  redirect("/app");
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
