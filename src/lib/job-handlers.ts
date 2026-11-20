import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { runBroadcast } from "./broadcasts";
import { resumeFlowAfterDelay, runRuleForContact, startFlowById } from "./engine";
import { withRuleDepth } from "./automations";
import { deliverWebhook } from "./webhooks";
import { sendReminder } from "./booking";
import { and, sql } from "drizzle-orm";
import type { Job } from "./jobs";
import { conversationFor } from "./messages";
import { scheduleStep } from "./sequences";

type Handler = (payload: Record<string, unknown>, job: Job) => Promise<void>;

export const jobHandlers: Record<string, Handler> = {
  "flow.resume": (p) =>
    resumeFlowAfterDelay(p as { contactId: number; flowId: number; flowVersion: number; nodeId: string }),

  "broadcast.send": (p) => runBroadcast(Number(p.broadcastId)),

  "booking.reminder": (p) => sendReminder(Number(p.bookingId)),

  "webhook.deliver": (p) => deliverWebhook(p as { endpointId: number; body: Record<string, unknown> }),

  "rule.run": async (p) => {
    const { workspaceId, event, contactId, filterValue, depth } = p as {
      workspaceId: number;
      event: schema.RuleEvent;
      contactId: number;
      filterValue: string;
      depth: number;
    };
    const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    if (!workspace?.active || workspace.deletedAt) return;
    const rules = await db
      .select()
      .from(schema.automationRules)
      .where(and(eq(schema.automationRules.workspaceId, workspaceId), eq(schema.automationRules.event, event), eq(schema.automationRules.active, true)));
    for (const rule of rules) {
      if (rule.eventFilter && rule.eventFilter.toLowerCase() !== filterValue.toLowerCase()) continue;
      // Events caused by this rule's actions run one level deeper (loop protection).
      const ran = await withRuleDepth(depth + 1, () => runRuleForContact(workspace, contactId, rule));
      if (ran) {
        await db
          .update(schema.automationRules)
          .set({ runCount: sql`${schema.automationRules.runCount} + 1`, lastRunAt: new Date() })
          .where(eq(schema.automationRules.id, rule.id));
      }
    }
  },

  "sequence.step": async (p) => {
    const { enrollmentId, generation, step } = p as { enrollmentId: number; generation: number; step: number };
    const [row] = await db
      .select({ enrollment: schema.sequenceEnrollments, sequence: schema.sequences, contact: schema.contacts, workspace: schema.workspaces })
      .from(schema.sequenceEnrollments)
      .innerJoin(schema.sequences, eq(schema.sequenceEnrollments.sequenceId, schema.sequences.id))
      .innerJoin(schema.contacts, eq(schema.sequenceEnrollments.contactId, schema.contacts.id))
      .innerJoin(schema.workspaces, eq(schema.sequences.workspaceId, schema.workspaces.id))
      .where(eq(schema.sequenceEnrollments.id, enrollmentId));
    // Stale job: unsubscribed, resubscribed (new generation) or already past this step.
    if (!row || row.enrollment.status !== "active" || row.enrollment.generation !== generation || row.enrollment.nextStep !== step) return;

    const { enrollment, sequence, contact, workspace } = row;
    const finish = (status: "completed" | "cancelled") =>
      db.update(schema.sequenceEnrollments).set({ status, nextRunAt: null }).where(eq(schema.sequenceEnrollments.id, enrollment.id));

    if (!contact.subscribed || !sequence.active) return void (await finish("cancelled"));
    const current = sequence.steps[step];
    if (!current) return void (await finish("completed"));

    if (current.flowId && workspace.active && !workspace.deletedAt) {
      const conversation = await conversationFor(contact);
      if (conversation.mode === "bot") await startFlowById({ workspace, contact, conversation, flowId: current.flowId });
    }
    if (step + 1 < sequence.steps.length) await scheduleStep(enrollment, sequence, step + 1);
    else await finish("completed");
  },
};
