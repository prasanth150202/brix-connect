import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { getEntitlements } from "@/lib/billing/entitlements";
import { Shell } from "@/components/shell";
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

  const nav = [
    { href: `${base}/dashboard`, label: "Analytics" },
    { href: `${base}/inbox`, label: "Inbox" },
    { href: `${base}/pipelines`, label: "Pipelines" },
    { href: `${base}/contacts`, label: "Contacts" },
    ...(ent.features.ecommerce ? [{ href: `${base}/store`, label: "Store" }] : []),
    { href: `${base}/ai`, label: "AI Center" },
    { href: `${base}/flows`, label: "Flows" },
    { href: `${base}/broadcasts`, label: "Broadcasts" },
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
      sidebarTop={
        <Link href="/app" className="mb-4 block rounded-2xl bg-white/8 px-3.5 py-2.5 ring-1 ring-white/10 transition hover:bg-white/12">
          <span className="block truncate text-sm font-medium text-white">{workspace.name}</span>
          <span className="text-xs text-white/50">Switch account ⇄</span>
        </Link>
      }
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
