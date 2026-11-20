import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { emptyFlowGraph, flowGraphSchema } from "@/lib/flows/types";
import { FlowEditor } from "./editor";

export const metadata: Metadata = { title: "Flow builder" };

export default async function FlowEditorPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [flow] = await db
    .select()
    .from(schema.flows)
    .where(and(eq(schema.flows.id, Number(id) || 0), eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)));
  if (!flow) notFound();

  const [tags, fields, sequences, otherFlows, pipelines, calendars] = await Promise.all([
    db.select({ name: schema.tags.name }).from(schema.tags).where(eq(schema.tags.workspaceId, workspace.id)).orderBy(asc(schema.tags.name)),
    db
      .select({ name: schema.customFields.name })
      .from(schema.customFields)
      .where(eq(schema.customFields.workspaceId, workspace.id))
      .orderBy(asc(schema.customFields.name)),
    db
      .select({ id: schema.sequences.id, name: schema.sequences.name })
      .from(schema.sequences)
      .where(eq(schema.sequences.workspaceId, workspace.id))
      .orderBy(asc(schema.sequences.name)),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt), ne(schema.flows.id, flow.id)))
      .orderBy(asc(schema.flows.name)),
    db
      .select({ id: schema.pipelines.id, name: schema.pipelines.name, stages: schema.pipelines.stages })
      .from(schema.pipelines)
      .where(eq(schema.pipelines.workspaceId, workspace.id)),
    db.select({ id: schema.calendars.id, name: schema.calendars.name }).from(schema.calendars).where(eq(schema.calendars.workspaceId, workspace.id)),
  ]);

  const parsed = flowGraphSchema.safeParse(flow.draft);
  return (
    <FlowEditor
      wsId={String(workspace.id)}
      flowId={flow.id}
      name={flow.name}
      publishedVersion={flow.publishedVersion}
      inInbox={flow.inInbox}
      readOnly={!canManage(role)}
      initialGraph={parsed.success ? parsed.data : emptyFlowGraph()}
      tagSuggestions={tags.map((t) => t.name)}
      fieldSuggestions={fields.map((f) => f.name)}
      refs={{ sequences, flows: otherFlows, pipelines, calendars }}
    />
  );
}
