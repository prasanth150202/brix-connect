import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { specFromComponents, TEMPLATE_CATEGORIES } from "@/lib/wa-template-spec";
import { TemplateForm } from "../../template-form";

export const metadata: Metadata = { title: "Edit WhatsApp template" };

export default async function EditTemplatePage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const templateId = Number(id);
  if (!Number.isInteger(templateId)) notFound();
  const [row] = await db
    .select({ t: schema.whatsappTemplates })
    .from(schema.whatsappTemplates)
    .innerJoin(schema.channels, eq(schema.whatsappTemplates.channelId, schema.channels.id))
    .where(and(eq(schema.whatsappTemplates.id, templateId), eq(schema.channels.workspaceId, workspace.id)));
  if (!row) notFound();
  const t = row.t;
  const category = TEMPLATE_CATEGORIES.find((c) => c === t.category) ?? "UTILITY";
  const { spec, unsupported } = specFromComponents({ name: t.name, language: t.language, category }, t.components);

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/whatsapp-templates`} className="text-sm text-muted hover:text-foreground">
        ← WhatsApp templates
      </Link>
      <PageHeader
        title={`Edit ${t.name}`}
        description="Meta reviews the template again after an edit, so it can't be used until it's approved. Approved templates can be edited once per 24 hours, up to 10 times per 30 days."
      />
      {!canManage(role) ? (
        <Card>
          <p className="text-sm text-muted">Only owners and admins can edit templates.</p>
        </Card>
      ) : (
        <TemplateForm wsId={wsId} channels={[]} edit={{ templateId: t.id, spec, unsupported, status: t.status }} />
      )}
    </div>
  );
}
