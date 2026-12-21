import Link from "next/link";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireWorkspace } from "@/lib/auth";
import { getEntitlements } from "@/lib/billing/entitlements";
import { Shell } from "@/components/shell";
import { AccountSwitcher, type AccountOption } from "@/components/account-switcher";
import { Badge } from "@/components/ui";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ws: string }>;
}) {
  const { ws } = await params;
  const { session, workspace } = await requireWorkspace(ws);
  const ent = await getEntitlements(workspace);
  const base = `/app/${workspace.id}`;
  const memberships = await db
    .select({ id: schema.workspaces.id, name: schema.workspaces.name, active: schema.workspaces.active, role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaceMembers.workspaceId, schema.workspaces.id))
    .where(
      and(
        eq(schema.workspaceMembers.userId, session.user.id),
        eq(schema.workspaces.whitelabelId, session.whitelabel.id),
        isNull(schema.workspaces.deletedAt),
      ),
    )
    .orderBy(asc(schema.workspaces.name))
    .limit(50);
  const current: AccountOption = { id: workspace.id, name: workspace.name, active: workspace.active, role: memberships.find((m) => m.id === workspace.id)?.role ?? "admin" };
  const accounts: AccountOption[] = memberships.some((m) => m.id === workspace.id) ? memberships : [current, ...memberships];

  const nav = [
    { href: `${base}/dashboard`, label: "Analytics" },
    { href: `${base}/inbox`, label: "Inbox" },
    { href: `${base}/pipelines`, label: "Pipelines" },
    { href: `${base}/contacts`, label: "Contacts" },
    ...(ent.features.ecommerce ? [{ href: `${base}/store`, label: "Store" }] : []),
    { href: `${base}/ai`, label: "AI Center" },
    { href: `${base}/flows`, label: "Flows" },
    { href: `${base}/broadcasts`, label: "Broadcasts" },
    { href: `${base}/whatsapp-templates`, label: "WhatsApp templates" },
    { href: `${base}/tools`, label: "Tools" },
    { href: `${base}/channels`, label: "Channels" },
    { href: `${base}/team`, label: "Team" },
    ...(ent.billingEnabled ? [{ href: `${base}/billing`, label: "Billing" }] : []),
    { href: `${base}/settings`, label: "Settings" },
  ];

  return (
    <Shell
      session={session}
      nav={nav}
      sidebarTop={<AccountSwitcher current={current} accounts={accounts} />}
    >
      {!ent.ok && workspace.active ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          <span>
            <strong>The bot is paused.</strong> {ent.reason} Messages still arrive in the inbox.
          </span>
          <Link href={`${base}/billing`} className="font-medium underline">
            Go to Billing
          </Link>
        </div>
      ) : null}
      {!workspace.active ? (
        <div className="mb-6 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          This account is deactivated. The bot won&apos;t reply to anyone until an administrator reactivates it.
        </div>
      ) : workspace.devMode ? (
        <div className="mb-6 flex items-center gap-2 text-sm">
          <Badge tone="amber">Development mode</Badge>
          <span className="text-muted">The bot only replies to contacts tagged “tester”.</span>
        </div>
      ) : null}
      {children}
    </Shell>
  );
}
