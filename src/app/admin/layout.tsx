import Link from "next/link";
import { hasAdminPermission, requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { session, admin } = await requireAdmin();
  const can = (p: Parameters<typeof hasAdminPermission>[1]) => hasAdminPermission(admin, p);

  const nav = [
    can("analytics") && { href: "/admin", label: "Analytics", exact: true },
    can("workspaces") && { href: "/admin/workspaces", label: "Bot Accounts" },
    can("users") && { href: "/admin/users", label: "Users" },
    can("settings") && { href: "/admin/settings", label: "Settings" },
    admin.superAdmin && { href: "/admin/admins", label: "Admins" },
    can("settings") && { href: "/admin/templates", label: "Template Store" },
    can("billing") && { href: "/admin/plans", label: "Plans" },
    can("billing") && { href: "/admin/billing", label: "Client Billing" },
  ].filter((x): x is { href: string; label: string; exact?: boolean } => !!x);

  return (
    <Shell
      session={session}
      nav={nav}
      sidebarTop={
        <p className="mb-3 px-3.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Admin panel</p>
      }
      topRight={
        <Link href="/app" className="rounded-full bg-surface px-3.5 py-1.5 font-medium ring-1 ring-border hover:ring-gray-300">
          Back to app
        </Link>
      }
    >
      {children}
    </Shell>
  );
}
