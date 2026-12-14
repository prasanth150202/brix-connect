import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { deletePipeline } from "../actions";
import { Board } from "./board";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [pipeline] = await db
    .select()
    .from(schema.pipelines)
    .where(and(eq(schema.pipelines.id, Number(id) || 0), eq(schema.pipelines.workspaceId, workspace.id)));
  if (!pipeline) notFound();
  const cards = await db
    .select({
      id: schema.pipelineCards.id,
      contactId: schema.contacts.id,
      stageId: schema.pipelineCards.stageId,
      value: schema.pipelineCards.value,
      note: schema.pipelineCards.note,
      name: schema.contacts.name,
      channel: schema.contacts.channelType,
      conversationId: schema.conversations.id,
    })
    .from(schema.pipelineCards)
    .innerJoin(schema.contacts, eq(schema.pipelineCards.contactId, schema.contacts.id))
    .leftJoin(schema.conversations, eq(schema.conversations.contactId, schema.contacts.id))
    .where(eq(schema.pipelineCards.pipelineId, pipeline.id))
    .orderBy(asc(schema.pipelineCards.position), asc(schema.pipelineCards.id));
  const wsId = String(workspace.id);

  return (
    <div className="card-shadow flex h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border sm:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-7.5rem)]">
      <div className="flex items-center gap-4 border-b border-border bg-surface px-6 py-3">
        <Link href={`/app/${wsId}/pipelines`} className="text-sm text-muted hover:text-foreground">
          ← Pipelines
        </Link>
        <h1 className="text-lg font-semibold">{pipeline.name}</h1>
        {canManage(role) ? (
          <form action={deletePipeline.bind(null, wsId, pipeline.id)} className="ml-auto">
            <button className="text-sm text-red-600 hover:underline">Delete pipeline</button>
          </form>
        ) : null}
      </div>
      <Board
        wsId={wsId}
        pipelineId={pipeline.id}
        name={pipeline.name}
        stages={pipeline.stages}
        cards={cards}
        canEdit={role !== "viewer"}
        canManage={canManage(role)}
        currency={workspace.country === "IN" || !workspace.country ? "INR" : "USD"}
      />
    </div>
  );
}
