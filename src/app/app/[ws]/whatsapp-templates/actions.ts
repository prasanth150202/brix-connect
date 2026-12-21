"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireManager } from "@/lib/auth";
import { deleteTemplate, editTemplate, submitTemplate, syncChannelTemplates } from "@/lib/wa-templates";
import { TEMPLATE_CATEGORIES } from "@/lib/wa-template-spec";

const manager = (wsId: string) => requireManager(wsId, "manage WhatsApp templates");

type Done = { ok: true; message: string } | { ok: false; error: string };

// Shape only. What makes a template acceptable is checked by validateTemplateSpec.
const specSchema = z.object({
  name: z.string().max(600),
  language: z.string().max(20),
  category: z.enum(TEMPLATE_CATEGORIES),
  header: z.object({ text: z.string().max(200), example: z.string().max(200).optional() }).optional(),
  body: z.string().max(3000),
  bodyExamples: z.array(z.string().max(200)).max(30),
  footer: z.string().max(200).optional(),
  buttons: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("QUICK_REPLY"), text: z.string().max(100) }),
        z.object({ type: z.literal("URL"), text: z.string().max(100), url: z.string().max(2100), example: z.string().max(300).optional() }),
        z.object({ type: z.literal("PHONE_NUMBER"), text: z.string().max(100), phone: z.string().max(40) }),
      ]),
    )
    .max(12),
});

async function whatsappChannel(workspaceId: number, channelId: number) {
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, channelId), eq(schema.channels.workspaceId, workspaceId), eq(schema.channels.type, "whatsapp")));
  return channel?.active ? channel : null;
}

async function ownedTemplate(workspaceId: number, templateId: number) {
  const [row] = await db
    .select({ t: schema.whatsappTemplates, c: schema.channels })
    .from(schema.whatsappTemplates)
    .innerJoin(schema.channels, eq(schema.whatsappTemplates.channelId, schema.channels.id))
    .where(and(eq(schema.whatsappTemplates.id, templateId), eq(schema.channels.workspaceId, workspaceId), eq(schema.channels.type, "whatsapp")));
  return row?.c.active ? row : null;
}

const refresh = (workspaceId: number) => {
  revalidatePath(`/app/${workspaceId}/whatsapp-templates`);
  revalidatePath(`/app/${workspaceId}/broadcasts`);
};

/** Pull the latest templates and their statuses from Meta. */
export async function syncAction(wsId: string, channelId: number): Promise<Done> {
  const { workspace } = await manager(wsId);
  const channel = await whatsappChannel(workspace.id, channelId);
  if (!channel) return { ok: false, error: "WhatsApp channel not found." };
  const r = await syncChannelTemplates(channel);
  if (!r.ok) return r;
  refresh(workspace.id);
  return { ok: true, message: `Synced ${r.count} template${r.count === 1 ? "" : "s"}${r.removed ? `, removed ${r.removed} deleted at Meta` : ""}.` };
}

/** Submit a new template to Meta for review. */
export async function submitAction(wsId: string, channelId: number, input: unknown): Promise<Done> {
  const { workspace } = await manager(wsId);
  const spec = specSchema.safeParse(input);
  if (!spec.success) return { ok: false, error: "That template couldn't be read. Check the fields and try again." };
  const channel = await whatsappChannel(workspace.id, channelId);
  if (!channel) return { ok: false, error: "Choose a connected WhatsApp channel." };
  const r = await submitTemplate(channel, spec.data);
  if (!r.ok) return r;
  refresh(workspace.id);
  return { ok: true, message: "Submitted. Meta reviews it, usually within minutes to a day. The status updates here by itself." };
}

/** Change an existing template. Meta reviews it again. */
export async function editAction(wsId: string, templateId: number, input: unknown): Promise<Done> {
  const { workspace } = await manager(wsId);
  const spec = specSchema.safeParse(input);
  if (!spec.success) return { ok: false, error: "That template couldn't be read. Check the fields and try again." };
  const found = await ownedTemplate(workspace.id, templateId);
  if (!found) return { ok: false, error: "Template not found." };
  const r = await editTemplate(found.c, found.t, spec.data);
  if (!r.ok) return r;
  refresh(workspace.id);
  return { ok: true, message: "Sent to Meta for review again. It can't be used until it is approved." };
}

/** Delete a template at Meta (this language only). */
export async function deleteAction(wsId: string, templateId: number): Promise<Done> {
  const { workspace } = await manager(wsId);
  const found = await ownedTemplate(workspace.id, templateId);
  if (!found) return { ok: false, error: "Template not found." };
  const r = await deleteTemplate(found.c, found.t);
  if (!r.ok) return r;
  refresh(workspace.id);
  return { ok: true, message: "Deleted." };
}
