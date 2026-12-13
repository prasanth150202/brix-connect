import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, gt, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { apiAuth, apiError, readJson } from "@/lib/api";
import { emit } from "@/lib/automations";
import { assertWithinLimit, LimitError } from "@/lib/billing/entitlements";
import { addTag, tagNames, writeField } from "@/lib/contacts";
import { startFlowById } from "@/lib/engine";
import { conversationFor } from "@/lib/messages";
import { contactJson } from "@/lib/webhooks";

/**
 * GET /api/v1/contacts?search=&field=&value=&limit=&after=<id> — cursor-paginated by id.
 * `field` + `value` keep only contacts whose custom field equals the value exactly.
 */
export async function GET(request: NextRequest) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const q = request.nextUrl.searchParams;
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50));
  const after = Number(q.get("after")) || 0;
  const search = (q.get("search") ?? "").trim().slice(0, 100);
  const like = `%${search.replace(/[%_\\]/g, "\\$&")}%`;
  const field = (q.get("field") ?? "").trim();
  const value = q.get("value");
  if ((field && value === null) || (!field && value !== null && q.has("value"))) return apiError(400, "Send field and value together");
  if (field.length > 60) return apiError(400, "Field names are 1–60 characters");
  const rows = await db
    .select()
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.workspaceId, auth.workspace.id),
        gt(schema.contacts.id, after),
        field ? sql`${schema.contacts.fields} ->> ${field} = ${value}` : undefined,
        search ? or(ilike(schema.contacts.name, like), ilike(schema.contacts.email, like), ilike(schema.contacts.phone, like)) : undefined,
      ),
    )
    .orderBy(asc(schema.contacts.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return NextResponse.json({ data: page.map((c) => contactJson(c)), next_after: rows.length > limit ? page.at(-1)!.id : null });
}

const upsertSchema = z
  .object({
    channel: z.enum(["whatsapp", "messenger", "instagram", "telegram", "sms", "viber", "email"]).default("whatsapp"),
    /** The contact's id on the channel. For WhatsApp you can send `phone` instead. */
    channel_user_id: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(30).optional(),
    name: z.string().trim().max(100).optional(),
    email: z.email().optional(),
    fields: z.record(z.string().min(1).max(60), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()])).optional(),
    tags: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    /** Start this published flow for the contact after saving. */
    flow_id: z.number().int().positive().optional(),
  })
  .refine((v) => v.channel_user_id || (v.channel === "whatsapp" && v.phone), {
    message: "Send channel_user_id, or phone for WhatsApp contacts",
  });

/**
 * POST /api/v1/contacts — create or update a contact (also usable as an incoming
 * webhook from Zapier, Make, forms…). Matches on channel + channel_user_id / phone.
 */
export async function POST(request: NextRequest) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const ws = auth.workspace;
  const parsed = upsertSchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, parsed.error.issues[0].message, { path: parsed.error.issues[0].path });
  const d = parsed.data;

  const externalId = d.channel_user_id ?? (d.phone ?? "").replace(/\D/g, "");
  if (!externalId || (d.channel === "whatsapp" && !/^\d{7,15}$/.test(externalId)))
    return apiError(400, "WhatsApp contacts need a phone number in international format, e.g. +919876543210");

  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.workspaceId, ws.id), eq(schema.channels.type, d.channel), eq(schema.channels.active, true)));
  if (!channel) return apiError(422, `This bot account has no connected ${d.channel} channel`);

  let [contact] = await db
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.workspaceId, ws.id), eq(schema.contacts.channelType, d.channel), eq(schema.contacts.externalId, externalId)));
  const created = !contact;
  if (!contact) {
    try {
      await assertWithinLimit(ws, "contacts");
    } catch (e) {
      if (e instanceof LimitError) return apiError(403, e.message);
      throw e;
    }
    [contact] = await db
      .insert(schema.contacts)
      .values({
        workspaceId: ws.id,
        channelId: channel.id,
        channelType: d.channel,
        externalId,
        name: d.name ?? "",
        phone: d.channel === "whatsapp" ? `+${externalId}` : (d.phone ?? null),
        email: d.email ?? null,
      })
      .returning();
    await emit(ws.id, "contact_created", contact.id);
  } else {
    if (d.name !== undefined) contact = await writeField(contact, "name", d.name);
    if (d.email !== undefined) contact = await writeField(contact, "email", d.email);
  }
  for (const [k, v] of Object.entries(d.fields ?? {})) contact = await writeField(contact, k, v === null ? null : String(v));
  for (const t of d.tags ?? []) await addTag(contact, t);

  let flowStarted: boolean | undefined;
  if (d.flow_id) {
    const conversation = await conversationFor(contact);
    flowStarted = conversation.mode === "bot" && (await startFlowById({ workspace: ws, contact, conversation, flowId: d.flow_id }));
  }
  return NextResponse.json(
    { data: contactJson(contact, await tagNames(contact.id)), created, ...(d.flow_id ? { flow_started: flowStarted } : {}) },
    { status: created ? 201 : 200 },
  );
}
