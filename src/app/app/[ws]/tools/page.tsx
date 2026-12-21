import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { Badge, PageHeader } from "@/components/ui";
import { ToolIcon, type ToolIconName } from "@/components/tool-icons";

export const metadata: Metadata = { title: "Tools" };

type Tool = { title: string; description: string; icon: ToolIconName; href?: string; milestone?: string };

export default async function ToolsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, session } = await requireWorkspace(ws);
  const base = `/app/${workspace.id}`;

  const tools: Tool[] = [
    { title: "Drip sequences", icon: "sequences", description: "Send a series of flows over days or weeks to nurture contacts.", href: `${base}/sequences` },
    { title: "Broadcasts", icon: "broadcasts", description: "Message a tagged audience now or at a scheduled time.", href: `${base}/broadcasts` },
    { title: "WhatsApp templates", icon: "whatsapp-templates", description: "Create message templates, submit them to Meta, and see which are approved.", href: `${base}/whatsapp-templates` },
    { title: "Keyword triggers", icon: "keywords", description: "Start a flow when a message matches a keyword. Set them on a flow's Start step.", href: `${base}/flows` },
    { title: "AI replies", icon: "ai", description: "Answer questions with AI trained on your business information.", href: `${base}/ai` },
    { title: "Website chat", icon: "webchat", description: "Embed a chat widget on your website.", href: `${base}/settings` },
    { title: "Triggers & actions", icon: "automations", description: "Run actions automatically when events happen (tag added, field changed, stage moved…).", href: `${base}/automations` },
    { title: "Store", icon: "store", description: "Sell products in chat: catalog, carts, orders and payments you mark by hand.", href: `${base}/store` },
    { title: "Pipelines", icon: "pipelines", description: "Track contacts through stages on a drag-and-drop board.", href: `${base}/pipelines` },
    ...(session.whitelabel.templateStoreEnabled
      ? [{ title: "Template store", icon: "template-store", description: "Install ready-made flows, or share yours.", href: `${base}/templates` }]
      : []),
    { title: "Comment & story automations", icon: "comments", description: "Reply to Facebook and Instagram comments; start flows from story replies.", href: `${base}/comments` },
    { title: "Entry points & QR codes", icon: "entry-points", description: "Tracked links and QR codes that open a chat, tag the contact and start a flow.", href: `${base}/entry-points` },
    { title: "Appointment booking", icon: "booking", description: "Calendars with opening hours; contacts book through a personal link.", href: `${base}/calendars` },
    { title: "Webhooks & API", icon: "developers", description: "Send events to your systems, and manage contacts and messages from them.", href: `${base}/developers` },
  ];

  return (
    <div>
      <PageHeader title="Tools" description="Automations to grow and engage your audience." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((t) => {
          const body = (
            <div className={`h-full rounded-xl border border-border bg-surface p-5 ${t.href ? "transition hover:border-brand" : "opacity-70"}`}>
              <div className="flex items-start gap-3">
                <ToolIcon name={t.icon} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-semibold">{t.title}</h2>
                    {t.milestone ? <Badge tone="amber">{t.milestone}</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-muted">{t.description}</p>
                </div>
              </div>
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
