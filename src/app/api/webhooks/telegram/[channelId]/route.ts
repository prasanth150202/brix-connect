import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseTelegramUpdate } from "@/lib/channels/telegram";
import { secretOf } from "@/lib/crypto";
import { enqueue } from "@/lib/queue";

/** Each Telegram bot gets its own URL; Telegram sends our per-bot secret in a header. */
export async function POST(request: Request, { params }: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await params;
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, Number(channelId) || 0), eq(schema.channels.type, "telegram"), eq(schema.channels.active, true)));
  if (!channel) return new Response("Not found", { status: 404 });

  const given = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const expected = Buffer.from(secretOf(channel, "webhookSecret"));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response("Forbidden", { status: 403 });

  const parsed = parseTelegramUpdate(await request.json().catch(() => null));
  if (parsed) {
    await enqueue([
      { channelId: channel.id, contactKey: `${channel.id}:${parsed.contactKeySuffix}`, providerEventId: parsed.providerEventId, payload: parsed.event },
    ]);
  }
  return NextResponse.json({ ok: true });
}
