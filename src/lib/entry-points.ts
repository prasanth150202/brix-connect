import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

type EntryPoint = typeof schema.entryPoints.$inferSelect;
type Channel = typeof schema.channels.$inferSelect;

export const newCode = () => randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8);

const REF_IN_TEXT = /\bref:([A-Za-z0-9]{6,16})\b/;

/** Pull an entry-point code out of a message (WhatsApp pre-filled text, Telegram /start). */
export function refFromText(text: string): string | null {
  const m = REF_IN_TEXT.exec(text);
  if (m) return m[1];
  const start = /^\/start\s+([A-Za-z0-9]{6,16})\s*$/.exec(text.trim());
  return start ? start[1] : null;
}

/** Where a link should send people, per channel. `null` if the channel can't be linked to. */
export function deepLink(ep: EntryPoint, channel: Channel, origin: string): string | null {
  const cfg = channel.config as Record<string, string | undefined>;
  switch (channel.type) {
    case "whatsapp": {
      const phone = (cfg.displayPhone ?? "").replace(/\D/g, "");
      if (!phone) return null;
      const text = `${ep.prefill.trim() || "Hi!"} ref:${ep.code}`;
      return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    }
    case "messenger":
      return `https://m.me/${channel.externalId}?ref=${ep.code}`;
    case "instagram":
      return cfg.username ? `https://ig.me/m/${cfg.username}?ref=${ep.code}` : null;
    case "telegram":
      return cfg.username ? `https://t.me/${cfg.username}?start=${ep.code}` : null;
    case "webchat":
      return `${origin}/webchat/${channel.externalId}?ref=${ep.code}`;
    default:
      return null;
  }
}

export async function findEntryPoint(workspaceId: number, code: string): Promise<EntryPoint | null> {
  const [ep] = await db
    .select()
    .from(schema.entryPoints)
    .where(and(eq(schema.entryPoints.workspaceId, workspaceId), eq(schema.entryPoints.code, code)));
  return ep ?? null;
}

export async function countConversion(id: number) {
  await db
    .update(schema.entryPoints)
    .set({ conversions: sql`${schema.entryPoints.conversions} + 1` })
    .where(eq(schema.entryPoints.id, id));
}
