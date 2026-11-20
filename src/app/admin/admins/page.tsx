import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { removeAdmin } from "../actions";
import { AddAdminForm } from "./add-admin-form";

export const metadata: Metadata = { title: "Admins" };

const PERMS = ["settings", "workspaces", "users", "analytics", "billing"] as const;
const tick = (on: boolean) => (on ? "✓" : "—");

export default async function AdminAdmins() {
  const { session, admin } = await requireAdmin();
  if (!admin.superAdmin) redirect("/admin");

  const rows = await db
    .select({ admin: schema.whitelabelAdmins, user: schema.users })
    .from(schema.whitelabelAdmins)
    .innerJoin(schema.users, eq(schema.whitelabelAdmins.userId, schema.users.id))
    .where(eq(schema.whitelabelAdmins.whitelabelId, session.whitelabel.id));

  return (
    <div className="space-y-6">
      <PageHeader title="Admins" description="Your team members who can use this admin panel." />
      <Table head={["Name", "Email", "Super admin", "Settings", "Bot accounts", "Users", "Analytics", "Billing", ""]}>
        {rows.map(({ admin: a, user }) => (
          <tr key={user.id}>
            <Td className="font-medium">{user.name || "—"}</Td>
            <Td>{user.email}</Td>
            <Td>{tick(a.superAdmin)}</Td>
            {PERMS.map((p) => (
              <Td key={p}>{tick(a.superAdmin || a.permissions[p])}</Td>
            ))}
            <Td className="text-right">
              {user.id !== session.user.id ? (
                <form action={removeAdmin.bind(null, user.id)}>
                  <button className="text-red-600 hover:underline">Remove</button>
                </form>
              ) : (
                <span className="text-xs text-muted">You</span>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="max-w-2xl">
        <h2 className="font-semibold">Add or update an admin</h2>
        <AddAdminForm perms={[...PERMS]} />
      </Card>
    </div>
  );
}
