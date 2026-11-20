import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { schedule } from "./jobs";

export const RULE_EVENTS: { id: schema.RuleEvent; label: string; filter?: "tag" | "field" | "stage" }[] = [
  { id: "contact_created", label: "A new contact is created" },
  { id: "tag_added", label: "A tag is added", filter: "tag" },
  { id: "tag_removed", label: "A tag is removed", filter: "tag" },
  { id: "field_changed", label: "A field changes", filter: "field" },
  { id: "handed_over", label: "A chat is handed to a human" },
  { id: "conversation_archived", label: "A chat is archived" },
  { id: "pipeline_stage_changed", label: "A contact moves to a pipeline stage", filter: "stage" },
];

/** Rules triggered by rules are allowed this many levels deep, so rules can't loop forever. */
const MAX_DEPTH = 3;
const depthStore = new AsyncLocalStorage<{ depth: number }>();

/** Run `fn` as part of a rule at `depth`; events it emits are one level deeper. */
export function withRuleDepth<T>(depth: number, fn: () => Promise<T>) {
  return depthStore.run({ depth }, fn);
}

/**
 * Something happened to a contact. If any active rule listens for it, queue a job
 * that evaluates the rules (asynchronously, outside the current request/flow).
 */
export async function emit(workspaceId: number, event: schema.RuleEvent, contactId: number, filterValue = ""): Promise<void> {
  const depth = depthStore.getStore()?.depth ?? 0;
  if (depth >= MAX_DEPTH) return;
  try {
    const [rule] = await db
      .select({ id: schema.automationRules.id })
      .from(schema.automationRules)
      .where(
        and(
          eq(schema.automationRules.workspaceId, workspaceId),
          eq(schema.automationRules.event, event),
          eq(schema.automationRules.active, true),
        ),
      )
      .limit(1);
    if (!rule) return;
    await schedule({ type: "rule.run", workspaceId, payload: { workspaceId, event, contactId, filterValue, depth } });
  } catch (e) {
    // Automations must never break the message path that emitted the event.
    console.error("[automations] emit failed", e);
  }
}
