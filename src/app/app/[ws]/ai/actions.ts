"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertFeature, LimitError } from "@/lib/billing/entitlements";
import { canManage, requireWorkspace } from "@/lib/auth";
import { CLAUDE_MODELS, generateReply, getAiSettings, systemPrompt } from "@/lib/ai";
import { encrypt } from "@/lib/crypto";

export type AiFormState = { error?: string; saved?: boolean } | undefined;

const schemaIn = z
  .object({
    provider: z.enum(["anthropic", "openai", "gemini"]),
    model: z.string().trim().regex(/^[\w.:/-]{2,80}$/, "Enter a model name, e.g. the one from your provider's docs"),
    apiKey: z.string().trim().max(500),
    instructions: z.string().max(20_000),
    knowledge: z.string().max(60_000),
    autoReply: z.boolean(),
  })
  .refine((v) => v.provider !== "anthropic" || CLAUDE_MODELS.some((m) => m.id === v.model), {
    message: "Choose one of the listed Claude models",
    path: ["model"],
  });

export async function saveAiSettings(wsId: string, _: AiFormState, form: FormData): Promise<AiFormState> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "You don't have permission to change AI settings." };
  try {
    await assertFeature(workspace, "ai");
  } catch (e) {
    if (e instanceof LimitError) return { error: e.message };
    throw e;
  }
  const parsed = schemaIn.safeParse({
    provider: form.get("provider"),
    model: form.get("model"),
    apiKey: form.get("apiKey") ?? "",
    instructions: form.get("instructions") ?? "",
    knowledge: form.get("knowledge") ?? "",
    autoReply: form.get("autoReply") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const existing = await getAiSettings(workspace.id);
  // Keep the saved key when the field is left blank, unless the provider changed.
  if (!d.apiKey && (!existing || existing.provider !== d.provider)) return { error: "Enter your API key for this provider." };
  if (d.apiKey && d.apiKey.length < 20) return { error: "That API key looks too short." };

  const values = {
    provider: d.provider,
    model: d.model,
    apiKey: d.apiKey ? encrypt(d.apiKey) : existing!.apiKey,
    instructions: d.instructions,
    knowledge: d.knowledge,
    autoReply: d.autoReply,
  };
  await db
    .insert(schema.aiSettings)
    .values({ workspaceId: workspace.id, ...values })
    .onConflictDoUpdate({ target: schema.aiSettings.workspaceId, set: values });
  revalidatePath(`/app/${workspace.id}/ai`);
  return { saved: true };
}

export async function removeAiSettings(wsId: string) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return;
  await db.delete(schema.aiSettings).where(eq(schema.aiSettings.workspaceId, workspace.id));
  revalidatePath(`/app/${workspace.id}/ai`);
}

/** Try the saved settings on a sample customer message. Nothing is sent to any contact. */
export async function testAiReply(wsId: string, message: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return { ok: false, error: "You don't have permission to test AI settings." };
  const text = message.trim().slice(0, 2000);
  if (!text) return { ok: false, error: "Type a customer message to test." };
  const settings = await getAiSettings(workspace.id);
  if (!settings) return { ok: false, error: "Save your AI settings first." };
  return generateReply(settings, systemPrompt(workspace.name, settings), [{ role: "user", text }]);
}
