import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDate } from "@/lib/dates";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, Button, Input, PageHeader, Table, Td } from "@/components/ui";
import { createFlow, deleteFlow, duplicateFlow } from "./actions";
import { ShareFlowButton } from "./share-button";

export const metadata: Metadata = { title: "Flows" };

export default async function FlowsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role, session } = await requireWorkspace(ws);
  const manage = canManage(role);
  const store = session.whitelabel.templateStoreEnabled;
  const [rows, triggers] = await Promise.all([
    db
      .select()
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)))
      .orderBy(desc(schema.flows.updatedAt)),
    db.select().from(schema.keywordTriggers).where(eq(schema.keywordTriggers.workspaceId, workspace.id)),
  ]);
  const keywordsFor = (id: number) => triggers.filter((t) => t.flowId === id).flatMap((t) => t.keywords);
  const wsId = String(workspace.id);

  return (
    <div>
      <PageHeader
        title="Flows"
        description="Conversations your bot runs. Publish a flow to make it live."
        actions={
          manage ? (
            <div className="flex flex-wrap items-center gap-3">
              {store ? (
                <Link href={`/app/${wsId}/templates`} className="text-sm text-link hover:underline">
                  Browse templates
                </Link>
              ) : null}
              <form action={createFlow.bind(null, wsId)} className="flex w-full gap-2 sm:w-auto">
                <Input name="name" placeholder="New flow name" aria-label="New flow name" className="min-w-0 flex-1 sm:w-56 sm:flex-none" />
                <Button>Create flow</Button>
              </form>
            </div>
          ) : null
        }
      />
      <Table head={["Name", "Status", "Keywords", "Used for", "Modified", ""]} empty={rows.length ? undefined : "No flows yet."}>
        {rows.map((f) => {
          const kws = keywordsFor(f.id);
          const uses = [workspace.welcomeFlowId === f.id && "Welcome", workspace.fallbackFlowId === f.id && "Fallback"].filter(Boolean);
          return (
            <tr key={f.id}>
              <Td className="font-medium">
                <Link href={`/app/${wsId}/flows/${f.id}`} className="hover:text-brand hover:underline">
                  {f.name}
                </Link>
              </Td>
              <Td>{f.published ? <Badge tone="green">Live · v{f.publishedVersion}</Badge> : <Badge>Draft</Badge>}</Td>
              <Td className="max-w-48 truncate text-muted">{kws.length ? kws.join(", ") : "—"}</Td>
              <Td>{uses.length ? uses.join(", ") : "—"}</Td>
              <Td className="text-muted">{formatDate(f.updatedAt, workspace.timezone)}</Td>
              <Td className="whitespace-nowrap text-right">
                <Link href={`/app/${wsId}/flows/${f.id}`} className="mr-3 text-link hover:underline">
                  Edit
                </Link>
                {manage ? (
                  <>
                    {store ? <ShareFlowButton wsId={wsId} flowId={f.id} /> : null}
                    <form action={duplicateFlow.bind(null, wsId, f.id)} className="mr-3 inline">
                      <button className="text-link hover:underline">Duplicate</button>
                    </form>
                    <form action={deleteFlow.bind(null, wsId, f.id)} className="inline">
                      <button className="text-red-600 hover:underline">Delete</button>
                    </form>
                  </>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </Table>
      <p className="mt-4 text-sm text-muted">
        Choose which flow greets new contacts and which one answers unmatched messages in{" "}
        <Link href={`/app/${wsId}/settings`} className="text-link hover:underline">
          Settings
        </Link>
        .
      </p>
    </div>
  );
}
