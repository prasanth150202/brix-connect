import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, apiError, loadContact, readJson } from "@/lib/api";
import { isBuiltinField, writeField } from "@/lib/contacts";

type Ctx = { params: Promise<{ id: string; name: string }> };

/** Path segments may or may not arrive decoded depending on the runtime; accept both. */
function fieldName(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

type Contact = NonNullable<Awaited<ReturnType<typeof loadContact>>>;

async function resolve(request: Request, { params }: Ctx): Promise<{ response: Response } | { contact: Contact; name: string }> {
  const auth = await apiAuth(request);
  if ("response" in auth) return { response: auth.response };
  const p = await params;
  const contact = await loadContact(auth.workspace.id, p.id);
  if (!contact) return { response: apiError(404, "Contact not found") };
  const name = fieldName(p.name).trim();
  if (!name || name.length > 60) return { response: apiError(400, "Field names are 1–60 characters") };
  if (isBuiltinField(name)) return { response: apiError(400, `"${name}" is a built-in attribute; update it with PATCH /api/v1/contacts/:id`) };
  return { contact, name };
}

export async function GET(request: Request, ctx: Ctx) {
  const r = await resolve(request, ctx);
  if ("response" in r) return r.response;
  const value = r.contact.fields[r.name];
  if (value === undefined || value === null) return apiError(404, "This contact has no value for that field");
  return NextResponse.json({ data: { name: r.name, value } });
}

const bodySchema = z.object({ value: z.union([z.string().max(1000), z.number(), z.boolean()]) });

/** PUT /api/v1/contacts/:id/fields/:name — set a value (the field is defined on first use). */
export async function PUT(request: Request, ctx: Ctx) {
  const r = await resolve(request, ctx);
  if ("response" in r) return r.response;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, "Send { value } as a string, number or boolean");
  const updated = await writeField(r.contact, r.name, String(parsed.data.value));
  return NextResponse.json({ data: { name: r.name, value: updated.fields[r.name] } });
}

export async function DELETE(request: Request, ctx: Ctx) {
  const r = await resolve(request, ctx);
  if ("response" in r) return r.response;
  await writeField(r.contact, r.name, null);
  return new Response(null, { status: 204 });
}
