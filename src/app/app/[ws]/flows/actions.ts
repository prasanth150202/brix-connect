"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireManager } from "@/lib/auth";
import { templateProblems } from "@/lib/wa-templates";
import { cleanEdges, emptyFlowGraph, flowGraphSchema, validateForPublish } from "@/lib/flows/types";

type Result = { ok: true; version?: number } | { ok: false; error: string; problems?: string[] };

const editable = (wsId: string) => requireManager(wsId, "edit flows");

async function ownFlow(workspaceId: number, flowId: number) {
  const [flow] = await db
    .select()
    .from(schema.flows)
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspaceId), isNull(schema.flows.deletedAt)));
  return flow ?? null;
}

export async function createFlow(wsId: string, form: FormData) {
  const { workspace } = await editable(wsId);
  const name = String(form.get("name") ?? "").trim().slice(0, 80) || "Untitled flow";
  const [flow] = await db.insert(schema.flows).values({ workspaceId: workspace.id, name, draft: emptyFlowGraph() }).returning();
  redirect(`/app/${workspace.id}/flows/${flow.id}`);
}

export async function renameFlow(wsId: string, flowId: number, name: string): Promise<Result> {
  const { workspace } = await editable(wsId);
  const clean = name.trim().slice(0, 80);
  if (!clean) return { ok: false, error: "Name can't be empty." };
  await db
    .update(schema.flows)
    .set({ name: clean })
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/flows`);
  return { ok: true };
}

export async function duplicateFlow(wsId: string, flowId: number) {
  const { workspace } = await editable(wsId);
  const flow = await ownFlow(workspace.id, flowId);
  if (!flow) return;
  await db.insert(schema.flows).values({ workspaceId: workspace.id, name: `${flow.name} (copy)`.slice(0, 80), draft: flow.draft });
  revalidatePath(`/app/${workspace.id}/flows`);
}

/** Saves the editor's current graph as a new flow (unpublished) and opens it. */
export async function saveAsCopy(wsId: string, flowId: number, graph: unknown): Promise<Result> {
  const { workspace } = await editable(wsId);
  const parsed = flowGraphSchema.safeParse(graph);
  if (!parsed.success) return { ok: false, error: `Flow is invalid: ${parsed.error.issues[0].message}` };
  const flow = await ownFlow(workspace.id, flowId);
  if (!flow) return { ok: false, error: "Flow not found." };
  const [copy] = await db
    .insert(schema.flows)
    .values({ workspaceId: workspace.id, name: `${flow.name} (copy)`.slice(0, 80), draft: cleanEdges(parsed.data) })
    .returning();
  revalidatePath(`/app/${workspace.id}/flows`);
  redirect(`/app/${workspace.id}/flows/${copy.id}`);
}

export async function deleteFlow(wsId: string, flowId: number) {
  const { workspace } = await editable(wsId);
  if (!(await ownFlow(workspace.id, flowId))) return;
  await db
    .update(schema.flows)
    .set({ deletedAt: new Date() })
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspace.id)));
  await db.delete(schema.keywordTriggers).where(and(eq(schema.keywordTriggers.flowId, flowId), eq(schema.keywordTriggers.workspaceId, workspace.id)));
  // Don't leave the account pointing at a deleted flow.
  await db
    .update(schema.workspaces)
    .set({
      welcomeFlowId: sql`case when ${schema.workspaces.welcomeFlowId} = ${flowId} then null else ${schema.workspaces.welcomeFlowId} end`,
      fallbackFlowId: sql`case when ${schema.workspaces.fallbackFlowId} = ${flowId} then null else ${schema.workspaces.fallbackFlowId} end`,
    })
    .where(eq(schema.workspaces.id, workspace.id));
  revalidatePath(`/app/${workspace.id}/flows`);
}

export async function saveDraft(wsId: string, flowId: number, graph: unknown): Promise<Result> {
  const { workspace } = await editable(wsId);
  const parsed = flowGraphSchema.safeParse(graph);
  if (!parsed.success) return { ok: false, error: `Flow is invalid: ${parsed.error.issues[0].message}` };
  const flow = await ownFlow(workspace.id, flowId);
  if (!flow) return { ok: false, error: "Flow not found." };
  await db.update(schema.flows).set({ draft: cleanEdges(parsed.data) }).where(eq(schema.flows.id, flow.id));
  return { ok: true };
}

export async function publishFlow(wsId: string, flowId: number, graph: unknown): Promise<Result> {
  const { workspace } = await editable(wsId);
  const parsed = flowGraphSchema.safeParse(graph);
  if (!parsed.success) return { ok: false, error: `Flow is invalid: ${parsed.error.issues[0].message}` };
  const clean = cleanEdges(parsed.data);
  const problems = [...validateForPublish(clean), ...(await templateProblems(workspace.id, clean))];
  if (problems.length) return { ok: false, error: "Fix these before publishing:", problems };

  const flow = await ownFlow(workspace.id, flowId);
  if (!flow) return { ok: false, error: "Flow not found." };
  const start = clean.nodes.find((n) => n.type === "start");
  const keywords = start?.type === "start" ? start.data.keywords.filter(Boolean) : [];

  const version = flow.publishedVersion + 1;
  await db.transaction(async (tx) => {
    await tx.update(schema.flows).set({ draft: clean, published: clean, publishedVersion: version }).where(eq(schema.flows.id, flow.id));
    await tx.delete(schema.keywordTriggers).where(eq(schema.keywordTriggers.flowId, flow.id));
    if (keywords.length && start?.type === "start") {
      await tx.insert(schema.keywordTriggers).values({
        workspaceId: workspace.id,
        flowId: flow.id,
        keywords,
        match: start.data.match,
      });
    }
  });
  revalidatePath(`/app/${workspace.id}/flows`);
  return { ok: true, version };
}

const inboxSchema = z.boolean();
export async function setFlowInInbox(wsId: string, flowId: number, inInbox: boolean) {
  const { workspace } = await editable(wsId);
  await db
    .update(schema.flows)
    .set({ inInbox: inboxSchema.parse(inInbox) })
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/flows`);
}
