import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { apiAuth, apiError, loadContact, readJson } from "@/lib/api";
import { addTag, removeTag, tagNames, writeField } from "@/lib/contacts";
import { contactJson } from "@/lib/webhooks";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  return NextResponse.json({ data: contactJson(contact, await tagNames(contact.id)) });
}

const patchSchema = z.object({
  name: z.string().trim().max(100).optional(),
  email: z.email().nullable().optional(),
  subscribed: z.boolean().optional(),
  fields: z.record(z.string().min(1).max(60), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()])).optional(),
  add_tags: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  remove_tags: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});

/** PATCH /api/v1/contacts/:id — update attributes, custom fields and tags. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  let contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  const parsed = patchSchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, parsed.error.issues[0].message, { path: parsed.error.issues[0].path });
  const d = parsed.data;

  if (d.name !== undefined) contact = await writeField(contact, "name", d.name);
  if (d.email !== undefined) contact = await writeField(contact, "email", d.email);
  for (const [k, v] of Object.entries(d.fields ?? {})) contact = await writeField(contact, k, v === null ? null : String(v));
  if (d.subscribed !== undefined) {
    [contact] = await db.update(schema.contacts).set({ subscribed: d.subscribed }).where(eq(schema.contacts.id, contact.id)).returning();
  }
  for (const t of d.add_tags ?? []) await addTag(contact, t);
  for (const t of d.remove_tags ?? []) await removeTag(contact, t);
  return NextResponse.json({ data: contactJson(contact, await tagNames(contact.id)) });
}
