import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateTime } from "@/lib/dates";
import { canManage, requireWorkspace } from "@/lib/auth";
import { RULE_EVENTS } from "@/lib/automations";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { setRuleActive } from "./actions";
import { NewRuleButton } from "./new-rule-button";

export const metadata: Metadata = { title: "Triggers & actions" };

export default async function AutomationsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const manage = canManage(role);
  const rules = await db
    .select()
    .from(schema.automationRules)
    .where(eq(schema.automationRules.workspaceId, workspace.id))
    .orderBy(desc(schema.automationRules.createdAt));

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/tools`} className="text-sm text-muted hover:text-foreground">
        ← Tools
      </Link>
      <PageHeader
        title="Triggers & actions"
        description="When something happens to a contact, check conditions and run actions automatically."
        actions={manage ? <NewRuleButton wsId={wsId} /> : null}
      />
      <Table head={["Rule", "When", "Runs", "Last run", "Status"]} empty={rules.length ? undefined : "No rules yet."}>
        {rules.map((r) => (
          <tr key={r.id}>
            <Td className="font-medium">
              <Link href={`/app/${wsId}/automations/${r.id}`} className="hover:text-brand hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td className="text-muted">
              {RULE_EVENTS.find((e) => e.id === r.event)?.label}
              {r.eventFilter ? `: “${r.eventFilter}”` : ""}
            </Td>
            <Td>{r.runCount}</Td>
            <Td className="text-muted">{r.lastRunAt ? formatDateTime(r.lastRunAt, workspace.timezone) : "Never"}</Td>
            <Td>
              {manage ? (
                <form action={setRuleActive.bind(null, wsId, r.id, !r.active)}>
                  <button>{r.active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}</button>
                </form>
              ) : r.active ? (
                <Badge tone="green">On</Badge>
              ) : (
                <Badge>Off</Badge>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
