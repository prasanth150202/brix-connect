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
    { title: "Pipelines", description: "Track contacts through stages on a drag-and-drop board.", href: `${base}/pipelines` },
    ...(session.whitelabel.templateStoreEnabled
      ? [{ title: "Template store", description: "Install ready-made flows, or share yours.", href: `${base}/templates` }]
      : []),
    { title: "Comment & story automations", description: "Reply to Facebook and Instagram comments and story replies.", milestone: "Milestone 6" },
    { title: "Entry-point links & QR codes", description: "Links and QR codes that open a chat and start a flow.", milestone: "Milestone 6" },
    { title: "Appointment booking", description: "Let contacts book a time with you.", milestone: "Milestone 6" },
    { title: "Webhooks", description: "Send events to other systems, or create contacts from them.", milestone: "Milestone 6" },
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
