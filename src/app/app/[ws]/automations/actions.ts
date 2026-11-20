"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { RULE_EVENTS } from "@/lib/automations";
import { assertFeature, LimitError } from "@/lib/billing/entitlements";
import { actionSchema, conditionRuleSchema } from "@/lib/flows/types";

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("You don't have permission to edit automations.");
  return access;
}

export async function createRule(wsId: string): Promise<{ error: string } | undefined> {
  const { workspace } = await manager(wsId);
  try {
    await assertFeature(workspace, "automations");
  } catch (e) {
    if (e instanceof LimitError) return { error: e.message };
    throw e;
  }
  const [rule] = await db
    .insert(schema.automationRules)
    .values({
      workspaceId: workspace.id,
      name: "New rule",
      event: "tag_added",
      conditions: { match: "all", rules: [] },
      actions: [{ type: "add_tag", tag: "" }],
      active: false,
    })
    .returning();
  redirect(`/app/${workspace.id}/automations/${rule.id}`);
}

const ruleSchema = z.object({
  name: z.string().trim().min(1, "Name the rule").max(80),
  event: z.enum(RULE_EVENTS.map((e) => e.id) as [schema.RuleEvent, ...schema.RuleEvent[]]),
  eventFilter: z.string().trim().max(100),
  conditions: z.object({ match: z.enum(["all", "any"]), rules: z.array(conditionRuleSchema).max(20) }),
  actions: z.array(actionSchema).min(1, "Add at least one action").max(20),
  active: z.boolean(),
});

export async function saveRule(wsId: string, ruleId: number, input: unknown): Promise<{ ok: boolean; error?: string }> {
  const { workspace } = await manager(wsId);
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const d = parsed.data;
  const incomplete = d.actions.find(
    (a) =>
      ((a.type === "add_tag" || a.type === "remove_tag") && !a.tag.trim()) ||
      ((a.type === "set_field" || a.type === "clear_field") && !a.field.trim()) ||
      ((a.type === "subscribe_sequence" || a.type === "unsubscribe_sequence") && !a.sequenceId) ||
      (a.type === "start_flow" && !a.flowId) ||
      (a.type === "move_to_stage" && (!a.pipelineId || !a.stageId)),
  );
  if (incomplete) return { ok: false, error: "Finish setting up every action (some are missing a tag, field, flow or stage)." };
  await db
    .update(schema.automationRules)
    .set(d)
    .where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/automations`);
  return { ok: true };
}

export async function setRuleActive(wsId: string, ruleId: number, active: boolean) {
  const { workspace } = await manager(wsId);
  await db
    .update(schema.automationRules)
    .set({ active })
    .where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/automations`);
}

export async function deleteRule(wsId: string, ruleId: number) {
  const { workspace } = await manager(wsId);
  await db.delete(schema.automationRules).where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.workspaceId, workspace.id)));
  redirect(`/app/${workspace.id}/automations`);
}
