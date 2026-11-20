"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { flowGraphSchema, stripAccountRefs } from "@/lib/flows/types";

/** Submit a flow to the white-label's template store (reviewed by the reseller). */
export async function shareFlow(wsId: string, flowId: number, description: string): Promise<{ error?: string; ok?: boolean }> {
  const { workspace, role, session } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "Only owners and admins can share flows." };
  if (!session.whitelabel.templateStoreEnabled) return { error: "The template store isn't enabled." };
  const [flow] = await db
    .select()
    .from(schema.flows)
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)));
  if (!flow) return { error: "Flow not found." };
  // Prefer the live version; fall back to the draft.
  const graph = flowGraphSchema.safeParse(flow.published ?? flow.draft);
  if (!graph.success) return { error: "This flow can't be shared in its current state." };
  await db.insert(schema.flowTemplates).values({
    whitelabelId: workspace.whitelabelId,
    sourceWorkspaceId: workspace.id,
    createdByUserId: session.user.id,
    name: flow.name,
    description: description.trim().slice(0, 500),
    graph: stripAccountRefs(graph.data),
  });
  return { ok: true };
}

/** Copy an approved template into this account as a new draft flow. */
export async function installTemplate(wsId: string, templateId: number) {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) throw new Error("Only owners and admins can install templates.");
  const [tpl] = await db
    .select()
    .from(schema.flowTemplates)
    .where(
      and(
        eq(schema.flowTemplates.id, templateId),
        eq(schema.flowTemplates.whitelabelId, workspace.whitelabelId),
        eq(schema.flowTemplates.status, "approved"),
      ),
    );
  if (!tpl) throw new Error("Template not found.");
  // Templates never carry keyword triggers into a new account automatically: they start as drafts.
  const [flow] = await db.insert(schema.flows).values({ workspaceId: workspace.id, name: tpl.name, draft: tpl.graph }).returning();
  await db
    .update(schema.flowTemplates)
    .set({ installs: sql`${schema.flowTemplates.installs} + 1` })
    .where(eq(schema.flowTemplates.id, tpl.id));
  revalidatePath(`/app/${workspace.id}/flows`);
  redirect(`/app/${workspace.id}/flows/${flow.id}`);
}
