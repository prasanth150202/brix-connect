import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { deleteSequence } from "../actions";
import { SequenceEditor } from "./editor";

export const metadata: Metadata = { title: "Sequence" };

export default async function SequencePage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [s] = await db
    .select()
    .from(schema.sequences)
    .where(and(eq(schema.sequences.id, Number(id) || 0), eq(schema.sequences.workspaceId, workspace.id)));
  if (!s) notFound();
  const flows = await db
    .select({ id: schema.flows.id, name: schema.flows.name, live: schema.flows.publishedVersion })
    .from(schema.flows)
    .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)))
    .orderBy(asc(schema.flows.name));
  const wsId = String(workspace.id);
  const manage = canManage(role);

  return (
    <div className="max-w-3xl space-y-6">
      <Link href={`/app/${wsId}/sequences`} className="text-sm text-muted hover:text-foreground">
        ← Drip sequences
      </Link>
      <SequenceEditor
        wsId={wsId}
        sequenceId={s.id}
        readOnly={!manage}
        initial={{ name: s.name, active: s.active, steps: s.steps }}
        flows={flows.map((f) => ({ id: f.id, name: f.live ? f.name : `${f.name} (not published)` }))}
      />
      {manage ? (
        <form action={deleteSequence.bind(null, wsId, s.id)}>
          <button className="text-sm text-red-600 hover:underline">Delete sequence</button>
        </form>
      ) : null}
    </div>
  );
}
