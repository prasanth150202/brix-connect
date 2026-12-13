import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, apiError, loadContact, readJson } from "@/lib/api";
import { addTag, tagsOf } from "@/lib/contacts";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/contacts/:id/tags */
export async function GET(request: Request, { params }: Ctx) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  return NextResponse.json({ data: await tagsOf(contact.id) });
}

const bodySchema = z.object({ name: z.string().trim().min(1).max(100) });

/** POST /api/v1/contacts/:id/tags — add a tag by name (created if new). Returns the contact's tags. */
export async function POST(request: Request, { params }: Ctx) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, "Send { name } with 1–100 characters");
  await addTag(contact, parsed.data.name);
  return NextResponse.json({ data: await tagsOf(contact.id) });
}
