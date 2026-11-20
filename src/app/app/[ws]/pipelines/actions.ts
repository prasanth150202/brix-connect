"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { moveContactToStage } from "@/lib/pipelines";

/** Agents can work the board; only owners/admins change its structure. */
async function member(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (access.role === "viewer") throw new Error("Read-only access");
  return access;
}
async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("You don't have permission to change pipelines.");
  return access;
}

const DEFAULT_STAGES = ["New", "Contacted", "Qualified", "Won", "Lost"];
const stageId = () => crypto.randomUUID().slice(0, 8);

export async function createPipeline(wsId: string, form: FormData) {
  const { workspace } = await manager(wsId);
  const name = String(form.get("name") ?? "").trim().slice(0, 80) || "Sales";
  const [p] = await db
    .insert(schema.pipelines)
    .values({ workspaceId: workspace.id, name, stages: DEFAULT_STAGES.map((n) => ({ id: stageId(), name: n })) })
    .returning();
  redirect(`/app/${workspace.id}/pipelines/${p.id}`);
}

async function ownPipeline(workspaceId: number, pipelineId: number) {
  const [p] = await db
    .select()
    .from(schema.pipelines)
    .where(and(eq(schema.pipelines.id, pipelineId), eq(schema.pipelines.workspaceId, workspaceId)));
  return p ?? null;
}

const stagesSchema = z
  .array(z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1, "Stage names can't be empty").max(40) }))
  .min(1, "Keep at least one stage")
  .max(15);

export async function saveStages(wsId: string, pipelineId: number, name: string, stages: unknown): Promise<{ error?: string }> {
  const { workspace } = await manager(wsId);
  const p = await ownPipeline(workspace.id, pipelineId);
  if (!p) return { error: "Pipeline not found." };
  const parsed = stagesSchema.safeParse(stages);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const kept = new Set(parsed.data.map((s) => s.id));
  await db.transaction(async (tx) => {
    await tx
      .update(schema.pipelines)
      .set({ name: name.trim().slice(0, 80) || p.name, stages: parsed.data })
      .where(eq(schema.pipelines.id, p.id));
    // Cards on a removed stage move to the first stage.
    for (const old of p.stages) {
      if (!kept.has(old.id)) {
        await tx
          .update(schema.pipelineCards)
          .set({ stageId: parsed.data[0].id })
          .where(and(eq(schema.pipelineCards.pipelineId, p.id), eq(schema.pipelineCards.stageId, old.id)));
      }
    }
  });
  revalidatePath(`/app/${workspace.id}/pipelines/${p.id}`);
  return {};
}

export async function deletePipeline(wsId: string, pipelineId: number) {
  const { workspace } = await manager(wsId);
  await db.delete(schema.pipelines).where(and(eq(schema.pipelines.id, pipelineId), eq(schema.pipelines.workspaceId, workspace.id)));
  redirect(`/app/${workspace.id}/pipelines`);
}

export async function moveCard(wsId: string, pipelineId: number, contactId: number, toStage: string): Promise<{ error?: string }> {
  const { workspace } = await member(wsId);
  const ok = await moveContactToStage(workspace.id, contactId, pipelineId, toStage);
  revalidatePath(`/app/${workspace.id}/pipelines/${pipelineId}`);
  return ok ? {} : { error: "That stage no longer exists." };
}

export async function addContactToPipeline(wsId: string, pipelineId: number, contactId: number): Promise<{ error?: string }> {
  const { workspace } = await member(wsId);
  const p = await ownPipeline(workspace.id, pipelineId);
  const [contact] = await db
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.workspaceId, workspace.id)));
  if (!p || !contact) return { error: "Not found." };
  const [existing] = await db
    .select()
    .from(schema.pipelineCards)
    .where(and(eq(schema.pipelineCards.pipelineId, p.id), eq(schema.pipelineCards.contactId, contact.id)));
  if (existing) return { error: "That contact is already on this board." };
  await moveContactToStage(workspace.id, contact.id, p.id, p.stages[0].id);
  revalidatePath(`/app/${workspace.id}/pipelines/${p.id}`);
  return {};
}

export async function updateCard(wsId: string, cardId: number, value: number | null, note: string) {
  const { workspace } = await member(wsId);
  const [card] = await db
    .select({ id: schema.pipelineCards.id, pipelineId: schema.pipelineCards.pipelineId })
    .from(schema.pipelineCards)
    .innerJoin(schema.pipelines, eq(schema.pipelineCards.pipelineId, schema.pipelines.id))
    .where(and(eq(schema.pipelineCards.id, cardId), eq(schema.pipelines.workspaceId, workspace.id)));
  if (!card) return;
  const v = value === null || !Number.isFinite(value) ? null : Math.max(0, Math.round(value * 100));
  await db.update(schema.pipelineCards).set({ value: v, note: note.slice(0, 1000) }).where(eq(schema.pipelineCards.id, card.id));
  revalidatePath(`/app/${workspace.id}/pipelines/${card.pipelineId}`);
}

export async function removeCard(wsId: string, cardId: number) {
  const { workspace } = await member(wsId);
  const [card] = await db
    .select({ id: schema.pipelineCards.id, pipelineId: schema.pipelineCards.pipelineId })
    .from(schema.pipelineCards)
    .innerJoin(schema.pipelines, eq(schema.pipelineCards.pipelineId, schema.pipelines.id))
    .where(and(eq(schema.pipelineCards.id, cardId), eq(schema.pipelines.workspaceId, workspace.id)));
  if (!card) return;
  await db.delete(schema.pipelineCards).where(eq(schema.pipelineCards.id, card.id));
  revalidatePath(`/app/${workspace.id}/pipelines/${card.pipelineId}`);
}

export async function searchContacts(wsId: string, q: string) {
  const { workspace } = await requireWorkspace(wsId);
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
  return db
    .select({ id: schema.contacts.id, name: schema.contacts.name, channel: schema.contacts.channelType, phone: schema.contacts.phone })
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.workspaceId, workspace.id),
        or(ilike(schema.contacts.name, like), ilike(schema.contacts.phone, like), ilike(schema.contacts.email, like)),
      ),
    )
    .limit(8);
}
