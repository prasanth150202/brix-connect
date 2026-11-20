"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertFeature  } from "@/lib/billing/entitlements";
import { canManage, requireWorkspace } from "@/lib/auth";

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("You don't have permission to edit sequences.");
  return access;
}

export async function createSequence(wsId: string, form: FormData) {
  const { workspace } = await manager(wsId);
  await assertFeature(workspace, "sequences"); // shown on the error page if not in the plan
  const name = String(form.get("name") ?? "").trim().slice(0, 80) || "Untitled sequence";
  const [s] = await db
    .insert(schema.sequences)
    .values({
      workspaceId: workspace.id,
      name,
      steps: [{ id: crypto.randomUUID().slice(0, 8), delay: { amount: 1, unit: "days" }, flowId: null }],
    })
    .returning();
  redirect(`/app/${workspace.id}/sequences/${s.id}`);
}

const stepsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(40),
      delay: z.object({ amount: z.number().int().min(1).max(10_000), unit: z.enum(["minutes", "hours", "days"]) }),
      flowId: z.number().int().positive().nullable(),
    }),
  )
  .max(50);

export async function saveSequence(
  wsId: string,
  sequenceId: number,
  input: { name: string; active: boolean; steps: unknown },
): Promise<{ ok: boolean; error?: string }> {
  const { workspace } = await manager(wsId);
  const steps = stepsSchema.safeParse(input.steps);
  if (!steps.success) return { ok: false, error: "Each step needs a delay between 1 and 10,000." };
  if (steps.data.some((s) => !s.flowId)) return { ok: false, error: "Choose a flow for every step." };
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "Name can't be empty." };

  // Only allow this workspace's flows.
  const ids = [...new Set(steps.data.map((s) => s.flowId!))];
  const owned = ids.length
    ? await db
        .select({ id: schema.flows.id })
        .from(schema.flows)
        .where(and(eq(schema.flows.workspaceId, workspace.id), inArray(schema.flows.id, ids)))
    : [];
  if (owned.length !== ids.length) return { ok: false, error: "A step points to a flow that doesn't exist." };

  await db
    .update(schema.sequences)
    .set({ name, active: input.active, steps: steps.data })
    .where(and(eq(schema.sequences.id, sequenceId), eq(schema.sequences.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/sequences`);
  return { ok: true };
}

export async function deleteSequence(wsId: string, sequenceId: number) {
  const { workspace } = await manager(wsId);
  await db.delete(schema.sequences).where(and(eq(schema.sequences.id, sequenceId), eq(schema.sequences.workspaceId, workspace.id)));
  redirect(`/app/${workspace.id}/sequences`);
}
