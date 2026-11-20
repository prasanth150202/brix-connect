import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, Button, Input, PageHeader, Table, Td } from "@/components/ui";
import { createSequence } from "./actions";

export const metadata: Metadata = { title: "Drip sequences" };

export default async function SequencesPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const rows = await db
    .select({
      s: schema.sequences,
      active: sql<number>`(select count(*)::int from sequence_enrollments e where e.sequence_id = ${schema.sequences.id} and e.status = 'active')`,
      completed: sql<number>`(select count(*)::int from sequence_enrollments e where e.sequence_id = ${schema.sequences.id} and e.status = 'completed')`,
    })
    .from(schema.sequences)
    .where(eq(schema.sequences.workspaceId, workspace.id))
    .orderBy(desc(schema.sequences.createdAt));

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/tools`} className="text-sm text-muted hover:text-foreground">
        ← Tools
      </Link>
      <PageHeader
        title="Drip sequences"
        description="A series of flows sent over time. Contacts join with the “Subscribe to sequence” action in a flow."
        actions={
          canManage(role) ? (
            <form action={createSequence.bind(null, wsId)} className="flex gap-2">
              <Input name="name" placeholder="New sequence name" className="w-56" />
              <Button>Create</Button>
            </form>
          ) : null
        }
      />
      <Table head={["Name", "Steps", "In progress", "Completed", "Status"]} empty={rows.length ? undefined : "No sequences yet."}>
        {rows.map(({ s, active, completed }) => (
          <tr key={s.id}>
            <Td className="font-medium">
              <Link href={`/app/${wsId}/sequences/${s.id}`} className="hover:text-brand hover:underline">
                {s.name}
              </Link>
            </Td>
            <Td>{s.steps.length}</Td>
            <Td>{active}</Td>
            <Td>{completed}</Td>
            <Td>{s.active ? <Badge tone="green">Active</Badge> : <Badge>Paused</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
