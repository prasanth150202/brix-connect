import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDate } from "@/lib/dates";
import { requireAdmin } from "@/lib/auth";
import { Badge, Input, PageHeader, Table, Td } from "@/components/ui";
import { adminDeleteWorkspace, toggleWorkspaceActive } from "../actions";
import { STATUS_LABEL } from "@/lib/billing/format";

export const metadata: Metadata = { title: "Bot Accounts" };

export default async function AdminWorkspaces({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { session } = await requireAdmin("workspaces");
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);

  const owner = db
    .select({ workspaceId: schema.workspaceMembers.workspaceId, email: schema.users.email })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.workspaceMembers.userId, schema.users.id))
    .where(eq(schema.workspaceMembers.role, "owner"))
    .as("owner");

  const rows = await db
    .select({
      ws: schema.workspaces,
      ownerEmail: owner.email,
      planName: schema.plans.name,
      contacts: sql<number>`(select count(*)::int from ${schema.contacts} c where c.workspace_id = ${schema.workspaces.id})`,
    })
    .from(schema.workspaces)
    .leftJoin(owner, eq(owner.workspaceId, schema.workspaces.id))
    .leftJoin(schema.plans, eq(schema.workspaces.planId, schema.plans.id))
    .where(
      and(
        eq(schema.workspaces.whitelabelId, session.whitelabel.id),
        isNull(schema.workspaces.deletedAt),
        q ? ilike(schema.workspaces.name, `%${q.replace(/[%_\\]/g, "\\$&")}%`) : undefined,
      ),
    )
    .orderBy(desc(schema.workspaces.createdAt))
    .limit(200);

  return (
    <div>
      <PageHeader title="Bot Accounts" description={`${rows.length} shown`} />
      <form className="mb-4 max-w-xs">
        <Input name="q" defaultValue={q} placeholder="Search by name…" />
      </form>
      <Table
        head={["Name", "Active", "Plan", "Status", "Contacts", "Created", "Owner", ""]}
        empty={rows.length ? undefined : "No bot accounts found."}
      >
        {rows.map(({ ws, ownerEmail, contacts, planName }) => (
          <tr key={ws.id}>
            <Td className="font-medium">{ws.name}</Td>
            <Td>
              <form action={toggleWorkspaceActive.bind(null, ws.id)}>
                <button
                  role="switch"
                  aria-checked={ws.active}
                  aria-label={ws.active ? "Deactivate" : "Activate"}
                  className={`relative h-6 w-11 rounded-full transition ${ws.active ? "bg-brand" : "bg-gray-300"}`}
                >
                  <span className={`absolute top-0.5 size-5 rounded-full bg-white transition ${ws.active ? "left-[1.375rem]" : "left-0.5"}`} />
                </button>
              </form>
            </Td>
            <Td>
              {planName ?? "Default"}
              <span className="block text-xs text-muted">{STATUS_LABEL[ws.subscriptionStatus]}</span>
            </Td>
            <Td>{ws.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Deactivated</Badge>}</Td>
            <Td>{contacts}</Td>
            <Td className="text-muted">{formatDate(ws.createdAt, ws.timezone)}</Td>
            <Td className="text-muted">{ownerEmail ?? "—"}</Td>
            <Td className="whitespace-nowrap text-right">
              <Link href={`/admin/workspaces/${ws.id}`} className="mr-3 text-link hover:underline">
                Manage
              </Link>
              <Link href={`/app/${ws.id}`} className="mr-3 text-link hover:underline">
                Open
              </Link>
              <form action={adminDeleteWorkspace.bind(null, ws.id)} className="inline">
                <button className="text-red-600 hover:underline">Delete</button>
              </form>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
