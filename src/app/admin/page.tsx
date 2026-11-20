import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hasAdminPermission, requireAdmin } from "@/lib/auth";
import { PageHeader, Stat } from "@/components/ui";

export const metadata: Metadata = { title: "Analytics" };

export default async function AdminAnalytics() {
  const { session, admin } = await requireAdmin();
  if (!hasAdminPermission(admin, "analytics")) redirect("/admin/workspaces");
  const wl = session.whitelabel.id;
  const weekAgo = sql`now() - interval '7 days'`;
  const count = sql<number>`count(*)::int`;

  const liveWorkspaces = and(eq(schema.workspaces.whitelabelId, wl), isNull(schema.workspaces.deletedAt));
  const [[ws], [wsNew], [users], [usersNew], [contacts]] = await Promise.all([
    db.select({ n: count }).from(schema.workspaces).where(liveWorkspaces),
    db.select({ n: count }).from(schema.workspaces).where(and(liveWorkspaces, gt(schema.workspaces.createdAt, weekAgo))),
    db.select({ n: count }).from(schema.users).where(eq(schema.users.whitelabelId, wl)),
    db.select({ n: count }).from(schema.users).where(and(eq(schema.users.whitelabelId, wl), gt(schema.users.createdAt, weekAgo))),
    db
      .select({ n: count })
      .from(schema.contacts)
      .innerJoin(schema.workspaces, eq(schema.contacts.workspaceId, schema.workspaces.id))
      .where(liveWorkspaces),
  ]);

  return (
    <div>
      <PageHeader title="Analytics" description="Across all bot accounts on your platform." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Bot accounts" value={ws.n} />
        <Stat label="New bot accounts" value={wsNew.n} sub="Last 7 days" />
        <Stat label="Users" value={users.n} />
        <Stat label="New users" value={usersNew.n} sub="Last 7 days" />
        <Stat label="Contacts" value={contacts.n} />
      </div>
      <p className="mt-6 text-sm text-muted">Daily charts and connected-channel breakdowns arrive in milestone 4.</p>
    </div>
  );
}
