import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateTime } from "@/lib/dates";
import { requireAdmin } from "@/lib/auth";
import { impersonateUser } from "@/app/session-actions";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { toggleUserBlocked } from "../actions";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsers() {
  const { session } = await requireAdmin("users");
  const rows = await db
    .select({
      user: schema.users,
      accounts: sql<number>`(select count(*)::int from ${schema.workspaceMembers} m join ${schema.workspaces} w on w.id = m.workspace_id where m.user_id = ${schema.users.id} and w.deleted_at is null)`,
    })
    .from(schema.users)
    .where(eq(schema.users.whitelabelId, session.whitelabel.id))
    .orderBy(desc(sql`coalesce(${schema.users.lastActiveAt}, ${schema.users.createdAt})`))
    .limit(200);

  return (
    <div>
      <PageHeader title="Users" description="Everyone who has signed in to your platform." />
      <Table head={["Name", "Email", "Bot accounts", "Sessions", "Last active", ""]}>
        {rows.map(({ user, accounts }) => (
          <tr key={user.id}>
            <Td className="font-medium">
              {user.name || "—"} {user.blocked ? <Badge tone="red">Blocked</Badge> : null}
            </Td>
            <Td>{user.email}</Td>
            <Td>{accounts}</Td>
            <Td>{user.sessionCount}</Td>
            <Td className="text-muted">{user.lastActiveAt ? `${formatDateTime(user.lastActiveAt, "UTC")} UTC` : "Never"}</Td>
            <Td className="whitespace-nowrap text-right">
              {user.id !== session.user.id ? (
                <>
                  {!user.blocked && !session.impersonatorUserId ? (
                    <form action={impersonateUser} className="mr-3 inline">
                      <input type="hidden" name="userId" value={user.id} />
                      <button className="text-link hover:underline">Log in as</button>
                    </form>
                  ) : null}
                  <form action={toggleUserBlocked.bind(null, user.id)} className="inline">
                    <button className="text-red-600 hover:underline">{user.blocked ? "Unblock" : "Block"}</button>
                  </form>
                </>
              ) : (
                <span className="text-xs text-muted">You</span>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
