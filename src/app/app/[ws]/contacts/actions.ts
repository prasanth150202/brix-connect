"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireMember } from "@/lib/auth";
import { importContacts, type ImportResult } from "@/lib/contact-import";
import { addTag, removeTag } from "@/lib/contacts";

export type ImportState = { error: string } | ImportResult | undefined;

const channels = z.enum(schema.channelType.enumValues);

export async function importContactsAction(wsId: string, _: ImportState, form: FormData): Promise<ImportState> {
  let access;
  try {
    access = await requireMember(wsId);
  } catch {
    return { error: "You have read-only access to this account." };
  }
  const channel = channels.safeParse(form.get("channel"));
  if (!channel.success) return { error: "Choose a channel." };

  const file = form.get("file");
  const pasted = String(form.get("text") ?? "");
  const text = file instanceof File && file.size > 0 ? await file.text() : pasted;
  if (!text.trim()) return { error: "Choose a CSV file or paste its contents." };
  if (text.length > 5_000_000) return { error: "That file is too large. Split it into smaller files." };

  const tags = String(form.get("tags") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  try {
    const result = await importContacts(access.workspace, { text, channel: channel.data, tags });
    revalidatePath(`/app/${wsId}/contacts`);
    return result;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The import failed." };
  }
}

async function ownContact(wsId: string, contactId: number) {
  const { workspace } = await requireMember(wsId);
  const [contact] = await db
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.workspaceId, workspace.id)));
  if (!contact) throw new Error("Contact not found");
  return contact;
}

export async function addContactTag(wsId: string, contactId: number, tag: string): Promise<{ error?: string }> {
  const name = z.string().trim().min(1, "Enter a tag name.").max(100, "Tags are up to 100 characters.").safeParse(tag);
  if (!name.success) return { error: name.error.issues[0].message };
  await addTag(await ownContact(wsId, contactId), name.data);
  revalidatePath(`/app/${wsId}/contacts`);
  return {};
}

export async function removeContactTag(wsId: string, contactId: number, tag: string): Promise<{ error?: string }> {
  await removeTag(await ownContact(wsId, contactId), tag);
  revalidatePath(`/app/${wsId}/contacts`);
  return {};
}
