import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { BUILTIN_FIELDS } from "@/lib/flows/types";
import { emit } from "./automations";
import { assertWithinLimit, LimitError } from "./billing/entitlements";

type Contact = typeof schema.contacts.$inferSelect;

export async function tagNames(contactId: number): Promise<string[]> {
  const rows = await db
    .select({ name: schema.tags.name })
    .from(schema.contactTags)
    .innerJoin(schema.tags, eq(schema.contactTags.tagId, schema.tags.id))
    .where(eq(schema.contactTags.contactId, contactId));
  return rows.map((r) => r.name);
}

export async function tagsOf(contactId: number): Promise<{ id: number; name: string }[]> {
  return db
    .select({ id: schema.tags.id, name: schema.tags.name })
    .from(schema.contactTags)
    .innerJoin(schema.tags, eq(schema.contactTags.tagId, schema.tags.id))
    .where(eq(schema.contactTags.contactId, contactId))
    .orderBy(schema.tags.name);
}

export async function addTag(contact: Pick<Contact, "id" | "workspaceId">, rawName: string) {
  const name = rawName.trim().slice(0, 100);
  if (!name) return;
  await db.insert(schema.tags).values({ workspaceId: contact.workspaceId, name }).onConflictDoNothing();
  const [tag] = await db
    .select()
    .from(schema.tags)
    .where(and(eq(schema.tags.workspaceId, contact.workspaceId), eq(schema.tags.name, name)));
  const added = await db.insert(schema.contactTags).values({ contactId: contact.id, tagId: tag.id }).onConflictDoNothing().returning();
  if (added.length) await emit(contact.workspaceId, "tag_added", contact.id, name);
}

export async function removeTag(contact: Pick<Contact, "id" | "workspaceId">, rawName: string) {
  const name = rawName.trim();
  const tags = await db
    .select({ id: schema.tags.id })
    .from(schema.tags)
    .where(and(eq(schema.tags.workspaceId, contact.workspaceId), eq(schema.tags.name, name)));
  if (tags.length === 0) return;
  const removed = await db
    .delete(schema.contactTags)
    .where(and(eq(schema.contactTags.contactId, contact.id), inArray(schema.contactTags.tagId, tags.map((t) => t.id))))
    .returning();
  if (removed.length) await emit(contact.workspaceId, "tag_removed", contact.id, name);
}

export const isBuiltinField = (f: string): f is (typeof BUILTIN_FIELDS)[number] => (BUILTIN_FIELDS as readonly string[]).includes(f);

export function readField(contact: Contact, field: string): string {
  if (isBuiltinField(field)) return contact[field] ?? "";
  const v = contact.fields[field];
  return v === undefined || v === null ? "" : String(v);
}

/**
 * Set a built-in attribute or a custom field (created on first use).
 * Returns the updated contact so callers can keep working with fresh values.
 */
export async function writeField(contact: Contact, field: string, value: string | null): Promise<Contact> {
  const before = readField(contact, field);
  const updated = await writeFieldRaw(contact, field, value);
  if (before !== readField(updated, field)) await emit(contact.workspaceId, "field_changed", contact.id, field);
  return updated;
}

async function writeFieldRaw(contact: Contact, field: string, value: string | null): Promise<Contact> {
  if (isBuiltinField(field)) {
    const [c] = await db
      .update(schema.contacts)
      .set({ [field]: field === "name" ? (value ?? "") : value })
      .where(eq(schema.contacts.id, contact.id))
      .returning();
    return c;
  }
  await db.insert(schema.customFields).values({ workspaceId: contact.workspaceId, name: field }).onConflictDoNothing();
  const fields = { ...contact.fields };
  if (value === null) delete fields[field];
  else fields[field] = value;
  const [c] = await db.update(schema.contacts).set({ fields }).where(eq(schema.contacts.id, contact.id)).returning();
  return c;
}

export type ContactInput = {
  channel: Contact["channelType"];
  /** The contact's id on the channel; for WhatsApp the phone number in digits. */
  externalId: string;
  name?: string;
  email?: string;
  phone?: string;
  fields?: Record<string, string | number | boolean | null>;
  tags?: string[];
};

export class ContactError extends Error {
  constructor(
    public code: "no_channel" | "limit",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Create or update a contact from outside the chat (API, CSV import).
 * Matches on channel + external id. Throws ContactError when the account has no
 * connected channel of that type or the plan's contact limit is reached.
 */
export async function saveContact(
  workspace: Parameters<typeof assertWithinLimit>[0],
  d: ContactInput,
): Promise<{ contact: Contact; created: boolean }> {
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.type, d.channel), eq(schema.channels.active, true)));
  if (!channel) throw new ContactError("no_channel", `This bot account has no connected ${d.channel} channel`);

  let [contact] = await db
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.workspaceId, workspace.id), eq(schema.contacts.channelType, d.channel), eq(schema.contacts.externalId, d.externalId)));
  const created = !contact;
  if (!contact) {
    try {
      await assertWithinLimit(workspace, "contacts");
    } catch (e) {
      if (e instanceof LimitError) throw new ContactError("limit", e.message);
      throw e;
    }
    [contact] = await db
      .insert(schema.contacts)
      .values({
        workspaceId: workspace.id,
        channelId: channel.id,
        channelType: d.channel,
        externalId: d.externalId,
        name: d.name ?? "",
        phone: d.channel === "whatsapp" ? `+${d.externalId}` : (d.phone ?? null),
        email: d.email ?? null,
      })
      .returning();
    await emit(workspace.id, "contact_created", contact.id);
  } else {
    if (d.name !== undefined) contact = await writeField(contact, "name", d.name);
    if (d.email !== undefined) contact = await writeField(contact, "email", d.email);
  }
  for (const [k, v] of Object.entries(d.fields ?? {})) contact = await writeField(contact, k, v === null ? null : String(v));
  for (const t of d.tags ?? []) await addTag(contact, t);
  return { contact, created };
}
