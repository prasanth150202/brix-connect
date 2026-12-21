import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { TemplateForm } from "../template-form";

export const metadata: Metadata = { title: "New WhatsApp template" };

export default async function NewTemplatePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const channels = await db
    .select({ id: schema.channels.id, name: schema.channels.name })
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.type, "whatsapp"), eq(schema.channels.active, true)))
    .orderBy(asc(schema.channels.id));

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/whatsapp-templates`} className="text-sm text-muted hover:text-foreground">
        ← WhatsApp templates
      </Link>
      <PageHeader title="New template" description="Write it once, submit it to Meta, and use it in broadcasts and flows when it's approved." />
      {!canManage(role) ? (
        <Card>
          <p className="text-sm text-muted">Only owners and admins can create templates.</p>
        </Card>
      ) : channels.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">Connect a WhatsApp number first.</p>
        </Card>
      ) : (
        <TemplateForm wsId={wsId} channels={channels} />
      )}
    </div>
  );
}
