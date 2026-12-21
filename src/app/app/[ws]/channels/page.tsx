import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, getAdminRecord, requireWorkspace } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { disconnectChannel } from "./actions";
import { ConnectForms } from "./connect-forms";
import { publicBaseUrl } from "@/lib/env";
import { metaLoginConfigured } from "@/lib/meta-oauth";

export const metadata: Metadata = { title: "Channels" };

function detail(c: typeof schema.channels.$inferSelect): string {
  switch (c.type) {
    case "whatsapp":
      return `Phone number ID ${c.externalId}`;
    case "messenger":
      return `Page ID ${c.externalId}`;
    case "instagram":
      return `Account ID ${c.externalId} · Page ${String(c.config.pageId ?? "")}`;
    case "telegram":
      return c.config.username ? `t.me/${String(c.config.username)}` : `Bot ${c.externalId}`;
    case "webchat":
      return "Embed it from Settings";
    default:
      return "";
  }
}

export default async function ChannelsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ws: string }>;
  searchParams: Promise<{ meta_ok?: string; meta_error?: string }>;
}) {
  const { ws } = await params;
  const { meta_ok: metaOk, meta_error: metaError } = await searchParams;
  const { workspace, role, session } = await requireWorkspace(ws);
  const manage = canManage(role);
  const channels = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.workspaceId, workspace.id))
    .orderBy(asc(schema.channels.createdAt));
  const isPlatformAdmin = !!(await getAdminRecord(session));
  const metaReady = !!process.env.META_APP_SECRET && !!process.env.META_VERIFY_TOKEN;
  const base = publicBaseUrl() ?? "";
  const facebookLogin = metaLoginConfigured() && !!base;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Channels" description="Where your bot talks to people. Each channel's messages arrive in the same inbox." />

      {metaOk ? <p className="rounded-md bg-green-50 px-4 py-3 text-sm text-green-900">Connected: {metaOk}</p> : null}
      {metaError ? <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">{metaError}</p> : null}

      <Card>
        <h2 className="mb-3 font-semibold">Connected</h2>
        <ul className="divide-y divide-border">
          {channels.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {c.name} <Badge>{c.type}</Badge>
                </p>
                <p className="truncate text-xs text-muted">{detail(c)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {c.active ? <Badge tone="green">Connected</Badge> : <Badge tone="red">Disconnected</Badge>}
                {manage && c.active && c.type !== "webchat" ? (
                  <form action={disconnectChannel.bind(null, String(workspace.id), c.id)}>
                    <button className="text-xs text-red-600 hover:underline">Disconnect</button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {manage ? (
        <>
          <h2 className="text-lg font-semibold">Add a channel</h2>
          {!metaReady ? (
            <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
              WhatsApp, Messenger and Instagram need the platform&apos;s Meta app to be configured (META_APP_SECRET and
              META_VERIFY_TOKEN). Telegram works without it.
            </p>
          ) : null}
          {facebookLogin ? (
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold">Facebook Pages and Instagram</h3>
                  <p className="mt-0.5 text-sm text-muted">
                    Sign in with Facebook, choose your Pages, and each Page connects as Messenger, plus its linked Instagram account.
                    No tokens to copy.
                  </p>
                </div>
                <a
                  href={`/api/meta/oauth/start?ws=${workspace.id}`}
                  className="inline-flex shrink-0 items-center rounded-md bg-[#1877f2] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
                >
                  Connect with Facebook
                </a>
              </div>
            </div>
          ) : null}
          <ConnectForms wsId={String(workspace.id)} />
        </>
      ) : null}

      {isPlatformAdmin ? (
        <Card>
          <h2 className="font-semibold">Platform webhook setup (admins only)</h2>
          <p className="mt-1 text-sm text-muted">
            In your Meta app, set this callback URL for the WhatsApp Business Account, Page and Instagram webhook products, with
            the verify token from META_VERIFY_TOKEN. Subscribe to the <code>messages</code> field (and{" "}
            <code>messaging_postbacks</code> for Pages).
          </p>
          <pre className="mt-3 overflow-x-auto rounded-md bg-gray-900 p-3 text-xs text-gray-100">{`${base || "https://YOUR-DOMAIN"}/api/webhooks/meta`}</pre>
          <p className="mt-2 text-xs text-muted">
            Meta app secret: {process.env.META_APP_SECRET ? "configured" : "missing"} · Verify token:{" "}
            {process.env.META_VERIFY_TOKEN ? "configured" : "missing"}
          </p>
        </Card>
      ) : null}
    </div>
  );
}
