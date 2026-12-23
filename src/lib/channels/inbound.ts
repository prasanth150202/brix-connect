import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueue } from "@/lib/queue";
import type { ParsedEvent } from "./whatsapp";

export type InboundEvent = ParsedEvent & { type: "whatsapp" | "messenger" | "instagram" };

/**
 * Queue verified webhook events for our active channels, matched on the provider's id (phone number id,
 * page id, IG account id). With `wabaId`, only channels on that WhatsApp business account can match.
 */
export async function enqueueForChannels(events: InboundEvent[], only: { wabaId?: string } = {}): Promise<number> {
  if (!events.length) return 0;
  const channels = await db
    .select({ id: schema.channels.id, type: schema.channels.type, externalId: schema.channels.externalId })
    .from(schema.channels)
    .where(
      and(
        inArray(schema.channels.externalId, [...new Set(events.map((e) => e.channelExternalId))]),
        eq(schema.channels.active, true),
        only.wabaId ? sql`${schema.channels.config}->>'wabaId' = ${only.wabaId}` : undefined,
      ),
    );
  return enqueue(
    events.flatMap((e) => {
      const ch = channels.find((c) => c.type === e.type && c.externalId === e.channelExternalId);
      return ch ? [{ channelId: ch.id, contactKey: `${ch.id}:${e.contactKeySuffix}`, providerEventId: e.providerEventId, payload: e.event }] : [];
    }),
  );
}
