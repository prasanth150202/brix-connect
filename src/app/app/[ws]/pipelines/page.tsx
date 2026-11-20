import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Button, Input, PageHeader, Table, Td } from "@/components/ui";
import { createPipeline } from "./actions";

export const metadata: Metadata = { title: "Pipelines" };

export default async function PipelinesPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const rows = await db
    .select({
      p: schema.pipelines,
      cards: sql<number>`(select count(*)::int from pipeline_cards c where c.pipeline_id = ${schema.pipelines.id})`,
    })
    .from(schema.pipelines)
    .where(eq(schema.pipelines.workspaceId, workspace.id))
    .orderBy(asc(schema.pipelines.createdAt));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipelines"
        description="Track contacts through stages, like a sales board. Flows and rules can move contacts automatically."
        actions={
          canManage(role) ? (
            <form action={createPipeline.bind(null, wsId)} className="flex gap-2">
              <Input name="name" placeholder="e.g. Sales" className="w-48" />
              <Button>Create pipeline</Button>
            </form>
          ) : null
        }
      />
      <Table head={["Pipeline", "Stages", "Contacts"]} empty={rows.length ? undefined : "No pipelines yet."}>
        {rows.map(({ p, cards }) => (
          <tr key={p.id}>
            <Td className="font-medium">
              <Link href={`/app/${wsId}/pipelines/${p.id}`} className="hover:text-brand hover:underline">
                {p.name}
              </Link>
            </Td>
            <Td className="text-muted">{p.stages.map((s) => s.name).join(" → ")}</Td>
            <Td>{cards}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
