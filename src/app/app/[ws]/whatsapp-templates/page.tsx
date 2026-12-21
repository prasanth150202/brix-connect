import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, ButtonLink, Card, PageHeader, Table, Td } from "@/components/ui";
import { DeleteButton, SyncButton } from "./buttons";

export const metadata: Metadata = { title: "WhatsApp templates" };

const tone = (status: string): "gray" | "green" | "red" | "amber" => {
  switch (status) {
    case "APPROVED":
      return "green";
    case "REJECTED":
    case "DISABLED":
      return "red";
    case "PENDING":
    case "PAUSED":
    case "IN_APPEAL":
      return "amber";
    default:
      return "gray";
  }
};

const FLASH: Record<string, string> = {
  submitted: "Submitted to Meta for review. The status updates here by itself once Meta decides.",
  edited: "Sent to Meta for review again. It can't be used until it is approved.",
};

export default async function WhatsAppTemplatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ ws: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { ws } = await params;
  const { done } = await searchParams;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const manage = canManage(role);

  const channels = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.type, "whatsapp"), eq(schema.channels.active, true)))
    .orderBy(asc(schema.channels.id));
  const templates = channels.length
    ? await db
        .select()
        .from(schema.whatsappTemplates)
        .where(inArray(schema.whatsappTemplates.channelId, channels.map((c) => c.id)))
        .orderBy(asc(schema.whatsappTemplates.name), asc(schema.whatsappTemplates.language))
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="WhatsApp templates"
        description="WhatsApp only delivers free-form messages within 24 hours of a contact's last message. To reach anyone else, send a template that Meta has approved."
        actions={manage && channels.length ? <ButtonLink href={`/app/${wsId}/whatsapp-templates/new`}>New template</ButtonLink> : null}
      />

      {done && FLASH[done] ? (
        <p role="status" className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">
          {FLASH[done]}
        </p>
      ) : null}

      {channels.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            Connect a WhatsApp number first. Your templates come from its WhatsApp business account.{" "}
            <Link href={`/app/${wsId}/channels`} className="text-link hover:underline">
              Go to Channels
            </Link>
          </p>
        </Card>
      ) : null}

      {channels.map((c) => {
        const rows = templates.filter((t) => t.channelId === c.id);
        return (
          <section key={c.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {c.name} <span className="text-sm font-normal text-muted">· {rows.filter((r) => r.status === "APPROVED").length} approved of {rows.length}</span>
              </h2>
              {manage ? <SyncButton wsId={wsId} channelId={c.id} /> : null}
            </div>
            <Table head={["Name", "Language", "Category", "Status", ""]} empty={rows.length ? undefined : "No templates yet. Create one, or sync the ones you already have at Meta."}>
              {rows.map((t) => (
                <tr key={t.id}>
                  <Td>
                    <div className="font-medium">{t.name}</div>
                    <div className="mt-0.5 max-w-md truncate text-xs text-muted" title={t.body}>
                      {t.body}
                    </div>
                  </Td>
                  <Td>{t.language}</Td>
                  <Td>{t.category ? t.category.toLowerCase() : "—"}</Td>
                  <Td>
                    <Badge tone={tone(t.status)}>{t.status.toLowerCase().replace(/_/g, " ")}</Badge>
                    {t.reason ? <div className="mt-1 max-w-56 text-xs text-muted">{t.reason}</div> : null}
                  </Td>
                  <Td className="whitespace-nowrap text-right">
                    {manage ? (
                      <>
                        {["APPROVED", "REJECTED", "PAUSED"].includes(t.status) ? (
                          <Link href={`/app/${wsId}/whatsapp-templates/${t.id}/edit`} className="mr-3 text-link hover:underline">
                            Edit
                          </Link>
                        ) : null}
                        <DeleteButton wsId={wsId} templateId={t.id} name={t.name} language={t.language} />
                      </>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </Table>
          </section>
        );
      })}

      {channels.length ? (
        <p className="text-xs text-muted">
          For statuses to update by themselves, subscribe your Meta app to the <span className="font-mono">message_template_status_update</span> field on the WhatsApp
          Business Account webhook. Without it, use Sync from Meta.
        </p>
      ) : null}
    </div>
  );
}
