import type { Metadata } from "next";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateTime } from "@/lib/dates";
import { requireWorkspace } from "@/lib/auth";
import { Badge, Input, PageHeader, Select, Table, Td, Button } from "@/components/ui";
import { ImportPanel, TagCell } from "./tools";

export const metadata: Metadata = { title: "Contacts" };

const LIMIT = 100;

export default async function ContactsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ws: string }>;
  searchParams: Promise<{ q?: string; tag?: string }>;
}) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const tag = (sp.tag ?? "").trim();
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;

  const where = and(
    eq(schema.contacts.workspaceId, workspace.id),
    q ? or(ilike(schema.contacts.name, like), ilike(schema.contacts.email, like), ilike(schema.contacts.phone, like)) : undefined,
    tag
      ? sql`exists (select 1 from ${schema.contactTags} ct join ${schema.tags} t on t.id = ct.tag_id where ct.contact_id = ${schema.contacts.id} and t.name = ${tag})`
      : undefined,
  );
  const [rows, [{ total }], allTags, channelRows] = await Promise.all([
    db.select().from(schema.contacts).where(where).orderBy(desc(schema.contacts.lastInteractionAt)).limit(LIMIT),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.contacts).where(where),
    db.select({ name: schema.tags.name }).from(schema.tags).where(eq(schema.tags.workspaceId, workspace.id)).orderBy(schema.tags.name),
    db
      .select({ type: schema.channels.type })
      .from(schema.channels)
      .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.active, true))),
  ]);

  const tagRows = rows.length
    ? await db
        .select({ contactId: schema.contactTags.contactId, name: schema.tags.name })
        .from(schema.contactTags)
        .innerJoin(schema.tags, eq(schema.contactTags.tagId, schema.tags.id))
        .where(inArray(schema.contactTags.contactId, rows.map((c) => c.id)))
        .orderBy(schema.tags.name)
    : [];
  const tagsByContact = new Map<number, string[]>();
  for (const t of tagRows) tagsByContact.set(t.contactId, [...(tagsByContact.get(t.contactId) ?? []), t.name]);

  const readOnly = role === "viewer";
  const filtered = !!(q || tag);

  return (
    <div>
      <PageHeader
        title="Contacts"
        description={`${total} contact${total === 1 ? "" : "s"}${filtered ? " match" : ""}${total > LIMIT ? `, showing the ${LIMIT} most recent` : ""}`}
      />
      {readOnly ? null : <ImportPanel wsId={String(workspace.id)} channels={[...new Set(channelRows.map((c) => c.type))]} />}

      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <div className="min-w-52 flex-1 sm:max-w-xs">
          <Input name="q" defaultValue={q} placeholder="Search name, email or phone" aria-label="Search contacts" />
        </div>
        <div className="w-full sm:w-48">
          <Select name="tag" defaultValue={tag} aria-label="Filter by tag">
            <option value="">All tags</option>
            {allTags.map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </Select>
        </div>
        <Button variant="secondary">Filter</Button>
        {filtered ? (
          <a href={`/app/${workspace.id}/contacts`} className="self-center text-sm text-muted hover:text-foreground">
            Clear
          </a>
        ) : null}
      </form>

      <Table
        head={["Name", "Channel", "Email", "Phone", "Tags", "Subscribed", "Last interaction"]}
        empty={rows.length ? undefined : filtered ? "No contacts match." : "Contacts appear here once people message your bot, or import a CSV above."}
      >
        {rows.map((c) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap font-medium">{c.name || "Unknown"}</Td>
            <Td>
              <Badge>{c.channelType}</Badge>
            </Td>
            <Td>{c.email ?? "—"}</Td>
            <Td>{c.phone ?? "—"}</Td>
            <Td>
              <TagCell wsId={String(workspace.id)} contactId={c.id} tags={tagsByContact.get(c.id) ?? []} suggestions="all" readOnly={readOnly} />
            </Td>
            <Td>{c.subscribed ? "Yes" : "No"}</Td>
            <Td className="whitespace-nowrap text-muted">{c.lastInteractionAt ? formatDateTime(c.lastInteractionAt, workspace.timezone) : "—"}</Td>
          </tr>
        ))}
      </Table>
      <datalist id="tags-all">
        {allTags.map((t) => (
          <option key={t.name} value={t.name} />
        ))}
      </datalist>
    </div>
  );
}
