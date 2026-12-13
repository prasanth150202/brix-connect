import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { BUILTIN_FIELDS } from "@/lib/flows/types";
import { emit } from "./automations";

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
