import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { Badge, PageHeader, Table, Td } from "@/components/ui";

export const metadata: Metadata = { title: "Template Store" };

async function setStatus(templateId: number, status: "approved" | "rejected" | "pending") {
  "use server";
  const { session } = await requireAdmin("settings");
  await db
    .update(schema.flowTemplates)
    .set({ status })
    .where(and(eq(schema.flowTemplates.id, templateId), eq(schema.flowTemplates.whitelabelId, session.whitelabel.id)));
  revalidatePath("/admin/templates");
}

async function remove(templateId: number) {
  "use server";
  const { session } = await requireAdmin("settings");
  await db
    .delete(schema.flowTemplates)
    .where(and(eq(schema.flowTemplates.id, templateId), eq(schema.flowTemplates.whitelabelId, session.whitelabel.id)));
  revalidatePath("/admin/templates");
}

const tone = { pending: "amber", approved: "green", rejected: "red" } as const;

export default async function AdminTemplates() {
  const { session } = await requireAdmin("settings");
  const rows = await db
    .select({ t: schema.flowTemplates, workspaceName: schema.workspaces.name, email: schema.users.email })
    .from(schema.flowTemplates)
    .leftJoin(schema.workspaces, eq(schema.flowTemplates.sourceWorkspaceId, schema.workspaces.id))
    .leftJoin(schema.users, eq(schema.flowTemplates.createdByUserId, schema.users.id))
    .where(eq(schema.flowTemplates.whitelabelId, session.whitelabel.id))
    .orderBy(desc(schema.flowTemplates.createdAt));

  return (
    <div>
      <PageHeader
        title="Template Store"
        description={
          session.whitelabel.templateStoreEnabled
            ? "Flows your clients shared. Approved ones appear in every account's template store."
            : "The template store is turned off. Enable it in Settings so clients can share and install templates."
        }
      />
      <Table head={["Template", "Shared by", "Steps", "Installs", "Status", ""]} empty={rows.length ? undefined : "Nothing shared yet."}>
        {rows.map(({ t, workspaceName, email }) => (
          <tr key={t.id}>
            <Td>
              <span className="font-medium">{t.name}</span>
              {t.description ? <span className="block text-xs text-muted">{t.description}</span> : null}
            </Td>
            <Td className="text-muted">
              {workspaceName ?? "—"}
              <span className="block text-xs">{email}</span>
            </Td>
            <Td>{t.graph.nodes.length}</Td>
            <Td>{t.installs}</Td>
            <Td>
              <Badge tone={tone[t.status]}>{t.status}</Badge>
            </Td>
            <Td className="whitespace-nowrap text-right">
              {t.status !== "approved" ? (
                <form action={setStatus.bind(null, t.id, "approved")} className="mr-3 inline">
                  <button className="text-link hover:underline">Approve</button>
                </form>
              ) : null}
              {t.status !== "rejected" ? (
                <form action={setStatus.bind(null, t.id, "rejected")} className="mr-3 inline">
                  <button className="text-muted hover:underline">{t.status === "approved" ? "Unpublish" : "Reject"}</button>
                </form>
              ) : null}
              <form action={remove.bind(null, t.id)} className="inline">
                <button className="text-red-600 hover:underline">Delete</button>
              </form>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
