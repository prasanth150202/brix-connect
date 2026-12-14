import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { Badge, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Tools" };

type Tool = { title: string; description: string; href?: string; milestone?: string };

export default async function ToolsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, session } = await requireWorkspace(ws);
  const base = `/app/${workspace.id}`;

  const tools: Tool[] = [
    { title: "Drip sequences", description: "Send a series of flows over days or weeks to nurture contacts.", href: `${base}/sequences` },
    { title: "Broadcasts", description: "Message a tagged audience now or at a scheduled time.", href: `${base}/broadcasts` },
    { title: "Keyword triggers", description: "Start a flow when a message matches a keyword. Set them on a flow's Start step.", href: `${base}/flows` },
    { title: "AI replies", description: "Answer questions with AI trained on your business information.", href: `${base}/ai` },
    { title: "Website chat", description: "Embed a chat widget on your website.", href: `${base}/settings` },
    { title: "Triggers & actions", description: "Run actions automatically when events happen (tag added, field changed, stage moved…).", href: `${base}/automations` },
    { title: "Store", description: "Sell products in chat: catalog, carts, orders and payments you mark by hand.", href: `${base}/store` },
    { title: "Pipelines", description: "Track contacts through stages on a drag-and-drop board.", href: `${base}/pipelines` },
    ...(session.whitelabel.templateStoreEnabled
      ? [{ title: "Template store", description: "Install ready-made flows, or share yours.", href: `${base}/templates` }]
      : []),
    { title: "Comment & story automations", description: "Reply to Facebook and Instagram comments; start flows from story replies.", href: `${base}/comments` },
    { title: "Entry points & QR codes", description: "Tracked links and QR codes that open a chat, tag the contact and start a flow.", href: `${base}/entry-points` },
    { title: "Appointment booking", description: "Calendars with opening hours; contacts book through a personal link.", href: `${base}/calendars` },
    { title: "Webhooks & API", description: "Send events to your systems, and manage contacts and messages from them.", href: `${base}/developers` },
  ];

  return (
    <div>
      <PageHeader title="Tools" description="Automations to grow and engage your audience." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((t) => {
          const body = (
            <div className={`h-full rounded-xl border border-border bg-surface p-5 ${t.href ? "transition hover:border-brand" : "opacity-70"}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{t.title}</h2>
                {t.milestone ? <Badge tone="amber">{t.milestone}</Badge> : null}
              </div>
              <p className="mt-1 text-sm text-muted">{t.description}</p>
            </div>
          );
          return t.href ? (
            <Link key={t.title} href={t.href}>
              {body}
            </Link>
          ) : (
            <div key={t.title}>{body}</div>
          );
        })}
      </div>
    </div>
  );
}
