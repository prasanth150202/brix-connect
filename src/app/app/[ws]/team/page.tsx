import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { changeRole, removeMember } from "./actions";
import { InviteForm, RoleSelect } from "./forms";

export const metadata: Metadata = { title: "Team" };

const ROLE_HELP = [
  ["Owner", "Everything, including billing and deleting the account."],
  ["Admin", "Everything except cancelling the subscription and deleting the account."],
  ["Agent", "Inbox and contacts: reply, assign, tag. Can't change flows or settings."],
  ["Viewer", "Read-only."],
];

export default async function TeamPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role, session } = await requireWorkspace(ws);
  const manage = canManage(role);
  const wsId = String(workspace.id);
  const members = await db
    .select({ user: schema.users, role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.workspaceMembers.userId, schema.users.id))
    .where(eq(schema.workspaceMembers.workspaceId, workspace.id))
    .orderBy(asc(schema.workspaceMembers.createdAt));

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Team" description="People who can use this bot account." />
      <Table head={["Name", "Email", "Role", ""]}>
        {members.map(({ user, role: r }) => {
          const editable = manage && r !== "owner" && user.id !== session.user.id;
          return (
            <tr key={user.id}>
              <Td className="font-medium">{user.name || "Invited"}</Td>
              <Td>{user.email}</Td>
              <Td>
                {editable ? (
                  <RoleSelect action={changeRole.bind(null, wsId, user.id)} value={r} />
                ) : (
                  <span className="capitalize">{r}</span>
                )}
              </Td>
              <Td className="text-right">
                {editable ? (
                  <form action={removeMember.bind(null, wsId, user.id)}>
                    <button className="text-red-600 hover:underline">Remove</button>
                  </form>
                ) : user.id === session.user.id ? (
                  <span className="text-xs text-muted">You</span>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </Table>
      {manage ? (
        <Card>
          <h2 className="font-semibold">Invite someone</h2>
          <InviteForm wsId={wsId} />
        </Card>
      ) : null}
      <Card>
        <h2 className="mb-2 font-semibold">Roles</h2>
        <dl className="grid grid-cols-[5rem_1fr] gap-y-1.5 text-sm">
          {ROLE_HELP.map(([r, d]) => (
            <div key={r} className="contents">
              <dt className="font-medium">{r}</dt>
              <dd className="text-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
