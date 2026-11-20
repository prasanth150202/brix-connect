import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { emit } from "./automations";

/** Put a contact on a pipeline stage (adding the card if needed). Returns false if the stage doesn't exist. */
export async function moveContactToStage(workspaceId: number, contactId: number, pipelineId: number, stageId: string): Promise<boolean> {
  const [pipeline] = await db
    .select()
    .from(schema.pipelines)
    .where(and(eq(schema.pipelines.id, pipelineId), eq(schema.pipelines.workspaceId, workspaceId)));
  if (!pipeline || !pipeline.stages.some((s) => s.id === stageId)) return false;

  const [existing] = await db
    .select()
    .from(schema.pipelineCards)
    .where(and(eq(schema.pipelineCards.pipelineId, pipelineId), eq(schema.pipelineCards.contactId, contactId)));
  if (existing?.stageId === stageId) return true;

  // New position: bottom of the target column.
  const [{ pos }] = await db
    .select({ pos: sql<number>`coalesce(max(${schema.pipelineCards.position}), -1)::int + 1` })
    .from(schema.pipelineCards)
    .where(and(eq(schema.pipelineCards.pipelineId, pipelineId), eq(schema.pipelineCards.stageId, stageId)));

  if (existing) {
    await db.update(schema.pipelineCards).set({ stageId, position: pos }).where(eq(schema.pipelineCards.id, existing.id));
  } else {
    await db.insert(schema.pipelineCards).values({ pipelineId, contactId, stageId, position: pos }).onConflictDoNothing();
  }
  await emit(workspaceId, "pipeline_stage_changed", contactId, stageId);
  return true;
}
