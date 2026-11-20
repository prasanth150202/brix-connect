import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { delayMs } from "@/lib/flows/types";
import { schedule } from "./jobs";

type Contact = typeof schema.contacts.$inferSelect;

/** Queue step `step` of an enrollment, counting its delay from now. */
export async function scheduleStep(
  enrollment: { id: number; generation: number },
  sequence: typeof schema.sequences.$inferSelect,
  step: number,
) {
  const s = sequence.steps[step];
  const runAt = new Date(Date.now() + delayMs(s.delay.amount, s.delay.unit));
  await db
    .update(schema.sequenceEnrollments)
    .set({ nextStep: step, nextRunAt: runAt })
    .where(eq(schema.sequenceEnrollments.id, enrollment.id));
  await schedule({
    type: "sequence.step",
    workspaceId: sequence.workspaceId,
    payload: { enrollmentId: enrollment.id, generation: enrollment.generation, step },
    runAt,
    key: `seq:${enrollment.id}:${enrollment.generation}:${step}`,
  });
}

/** Start (or restart from the first step) a sequence for a contact. */
export async function subscribeToSequence(contact: Contact, sequenceId: number): Promise<boolean> {
  const [sequence] = await db
    .select()
    .from(schema.sequences)
    .where(and(eq(schema.sequences.id, sequenceId), eq(schema.sequences.workspaceId, contact.workspaceId)));
  if (!sequence || !sequence.active || sequence.steps.length === 0) return false;

  const [enrollment] = await db
    .insert(schema.sequenceEnrollments)
    .values({ sequenceId, contactId: contact.id })
    .onConflictDoUpdate({
      target: [schema.sequenceEnrollments.sequenceId, schema.sequenceEnrollments.contactId],
      // A new generation makes jobs from any earlier subscription no-ops.
      set: { status: "active", nextStep: 0, generation: sql`${schema.sequenceEnrollments.generation} + 1` },
    })
    .returning();
  await scheduleStep(enrollment, sequence, 0);
  return true;
}

export async function unsubscribeFromSequence(contactId: number, sequenceId: number) {
  await db
    .update(schema.sequenceEnrollments)
    .set({
      status: "cancelled",
      nextRunAt: null,
      generation: sql`${schema.sequenceEnrollments.generation} + 1`,
    })
    .where(and(eq(schema.sequenceEnrollments.contactId, contactId), eq(schema.sequenceEnrollments.sequenceId, sequenceId)));
}
