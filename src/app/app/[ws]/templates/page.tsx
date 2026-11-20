import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Button, Card, PageHeader } from "@/components/ui";
import { installTemplate } from "./actions";

export const metadata: Metadata = { title: "Template store" };

export default async function TemplatesPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role, session } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  if (!session.whitelabel.templateStoreEnabled) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Template store" />
        <Card>
          <p className="text-sm text-muted">The template store isn&apos;t available on this platform.</p>
        </Card>
      </div>
    );
  }
  const templates = await db
    .select()
    .from(schema.flowTemplates)
    .where(and(eq(schema.flowTemplates.whitelabelId, workspace.whitelabelId), eq(schema.flowTemplates.status, "approved")))
    .orderBy(desc(schema.flowTemplates.installs), desc(schema.flowTemplates.createdAt));

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/flows`} className="text-sm text-muted hover:text-foreground">
        ← Flows
      </Link>
      <PageHeader title="Template store" description="Ready-made flows. Installing one adds it to your Flows as a draft to adjust and publish." />
      {templates.length === 0 ? <p className="text-sm text-muted">No templates yet.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col p-5">
            <h2 className="font-semibold">{t.name}</h2>
            <p className="mt-1 flex-1 text-sm text-muted">{t.description || "No description."}</p>
            <p className="mt-3 text-xs text-muted">
              {t.graph.nodes.length} steps · {t.installs} install{t.installs === 1 ? "" : "s"}
            </p>
            {canManage(role) ? (
              <form action={installTemplate.bind(null, wsId, t.id)} className="mt-3">
                <Button className="w-full">Install</Button>
              </form>
            ) : null}
          </Card>
        ))}
      </div>
    </div>
  );
}
