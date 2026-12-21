import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseCommentWebhook, parseMetaMessagingWebhook } from "@/lib/channels/meta";
import { parseWhatsAppWebhook, type ParsedEvent } from "@/lib/channels/whatsapp";
import { enqueue } from "@/lib/queue";
import { applyTemplateStatusUpdates, parseTemplateStatusWebhook } from "@/lib/wa-templates";

/**
 * One callback URL for the platform's Meta app: WhatsApp Cloud API, Messenger and
 * Instagram all post here. Configure it in the Meta app with META_VERIFY_TOKEN.
 */

/** Meta's subscription check. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const expected = process.env.META_VERIFY_TOKEN;
  if (expected && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === expected) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

function validSignature(raw: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let body: { object?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  let parsed: (ParsedEvent & { type: "whatsapp" | "messenger" | "instagram" })[] = [];
  if (body.object === "whatsapp_business_account") {
    // Template approvals and rejections have no contact, so they skip the queue: one cheap, idempotent update.
    await applyTemplateStatusUpdates(parseTemplateStatusWebhook(body));
    parsed = parseWhatsAppWebhook(body).map((e) => ({ ...e, type: "whatsapp" as const }));
  } else if (body.object === "page" || body.object === "instagram") {
    parsed = [...parseMetaMessagingWebhook(body), ...parseCommentWebhook(body)].map((e) => ({ ...e, type: e.platform }));
  }

  if (parsed.length) {
    // Map provider ids (phone number id / page id / IG account id) to our channels.
    const channels = await db
      .select({ id: schema.channels.id, type: schema.channels.type, externalId: schema.channels.externalId })
      .from(schema.channels)
      .where(
        and(
          inArray(schema.channels.externalId, [...new Set(parsed.map((p) => p.channelExternalId))]),
          eq(schema.channels.active, true),
        ),
      );
    const rows = parsed.flatMap((p) => {
      const ch = channels.find((c) => c.type === p.type && c.externalId === p.channelExternalId);
      return ch
        ? [{ channelId: ch.id, contactKey: `${ch.id}:${p.contactKeySuffix}`, providerEventId: p.providerEventId, payload: p.event }]
        : [];
    });
    await enqueue(rows);
  }
  // Always acknowledge quickly; Meta retries (and eventually disables) slow or failing webhooks.
  return NextResponse.json({ ok: true });
}
