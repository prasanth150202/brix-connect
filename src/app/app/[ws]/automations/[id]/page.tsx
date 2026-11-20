import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { RULE_EVENTS } from "@/lib/automations";
import { deleteRule } from "../actions";
import { RuleEditor } from "./rule-editor";

export const metadata: Metadata = { title: "Rule" };

export default async function RulePage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [rule] = await db
    .select()
    .from(schema.automationRules)
    .where(and(eq(schema.automationRules.id, Number(id) || 0), eq(schema.automationRules.workspaceId, workspace.id)));
  if (!rule) notFound();
  const wsId = String(workspace.id);
  const [tags, fields, sequences, flows, pipelines, calendars] = await Promise.all([
    db.select({ name: schema.tags.name }).from(schema.tags).where(eq(schema.tags.workspaceId, workspace.id)).orderBy(asc(schema.tags.name)),
    db.select({ name: schema.customFields.name }).from(schema.customFields).where(eq(schema.customFields.workspaceId, workspace.id)),
    db.select({ id: schema.sequences.id, name: schema.sequences.name }).from(schema.sequences).where(eq(schema.sequences.workspaceId, workspace.id)),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)))
      .orderBy(asc(schema.flows.name)),
    db
      .select({ id: schema.pipelines.id, name: schema.pipelines.name, stages: schema.pipelines.stages })
      .from(schema.pipelines)
      .where(eq(schema.pipelines.workspaceId, workspace.id)),
    db.select({ id: schema.calendars.id, name: schema.calendars.name }).from(schema.calendars).where(eq(schema.calendars.workspaceId, workspace.id)),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <Link href={`/app/${wsId}/automations`} className="text-sm text-muted hover:text-foreground">
        ← Triggers &amp; actions
      </Link>
      <RuleEditor
        wsId={wsId}
        ruleId={rule.id}
        readOnly={!canManage(role)}
        events={RULE_EVENTS}
        tags={tags.map((t) => t.name)}
        fields={fields.map((f) => f.name)}
        refs={{ sequences, flows, pipelines, calendars }}
        initial={{
          name: rule.name,
          event: rule.event,
          eventFilter: rule.eventFilter,
          conditions: rule.conditions,
          actions: rule.actions,
          active: rule.active,
        }}
      />
      {canManage(role) ? (
        <form action={deleteRule.bind(null, wsId, rule.id)}>
          <button className="text-sm text-red-600 hover:underline">Delete rule</button>
        </form>
      ) : null}
    </div>
  );
}
