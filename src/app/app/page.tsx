import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { getAdminRecord, requireSession } from "@/lib/auth";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui";
import { NewWorkspaceForm } from "./new-workspace-form";

export const metadata: Metadata = { title: "Your accounts" };

export default async function AccountsPage() {
  const session = await requireSession();
  const admin = await getAdminRecord(session);

  const rows = await db
    .select({ ws: schema.workspaces, role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaceMembers.workspaceId, schema.workspaces.id))
    .where(
      and(
        eq(schema.workspaceMembers.userId, session.user.id),
        eq(schema.workspaces.whitelabelId, session.whitelabel.id),
        isNull(schema.workspaces.deletedAt),
      ),
    )
    .orderBy(desc(schema.workspaces.createdAt));

  const canCreate = !session.whitelabel.onlyAdminsCreateWorkspaces || !!admin;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <PageHeader
        title="Your bot accounts"
        description={`Signed in as ${session.user.email}`}
        actions={
          <>
            {admin ? (
              <ButtonLink href="/admin" variant="secondary">
                Admin panel
              </ButtonLink>
            ) : null}
            <form action="/logout" method="post">
              <button className="rounded-md px-3 py-2 text-sm text-muted hover:text-foreground">Log out</button>
            </form>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map(({ ws, role }) => (
          <Link key={ws.id} href={`/app/${ws.id}`} className="block">
            <Card className="p-5 transition hover:border-brand">
              <div className="flex items-center justify-between">
                <p className="font-medium">{ws.name}</p>
                {!ws.active ? <Badge tone="red">Deactivated</Badge> : <Badge>{role}</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted">Account ID {ws.id}</p>
            </Card>
          </Link>
        ))}
        {rows.length === 0 ? <p className="text-sm text-muted">You don&apos;t have any bot accounts yet.</p> : null}
      </div>

      {canCreate ? (
        <Card className="mt-8">
          <h2 className="font-semibold">Create a new bot account</h2>
          <NewWorkspaceForm />
        </Card>
      ) : null}
    </div>
  );
}
