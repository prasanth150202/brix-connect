import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireWorkspace } from "@/lib/auth";
import { Badge, PageHeader, Table, Td } from "@/components/ui";

export const metadata: Metadata = { title: "Contacts" };

export default async function ContactsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireWorkspace(ws);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.workspaceId, workspace.id))
      .orderBy(desc(schema.contacts.lastInteractionAt))
      .limit(100),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.contacts)
      .where(eq(schema.contacts.workspaceId, workspace.id)),
  ]);

  return (
    <div>
      <PageHeader title="Contacts" description={`${total} contact${total === 1 ? "" : "s"}`} />
      <Table
        head={["Name", "Channel", "Email", "Phone", "Subscribed", "Last interaction"]}
        empty={rows.length ? undefined : "Contacts appear here once people message your bot."}
      >
        {rows.map((c) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap font-medium">{c.name || "Unknown"}</Td>
            <Td>
              <Badge>{c.channelType}</Badge>
            </Td>
            <Td>{c.email ?? "—"}</Td>
            <Td>{c.phone ?? "—"}</Td>
            <Td>{c.subscribed ? "Yes" : "No"}</Td>
            <Td className="whitespace-nowrap text-muted">{c.lastInteractionAt?.toLocaleString() ?? "—"}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
