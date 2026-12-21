import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertWithinLimit, LimitError } from "@/lib/billing/entitlements";
import { encryptAll } from "@/lib/crypto";

type ChannelType = (typeof schema.channelType.enumValues)[number];

/**
 * Create or refresh a channel. A provider account (number, page, bot) can belong to
 * one bot account only.
 */
export async function upsertChannel(opts: {
  workspaceId: number;
  type: ChannelType;
  externalId: string;
  name: string;
  config: Record<string, unknown>;
  secrets: Record<string, string>;
}): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const [existing] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.type, opts.type), eq(schema.channels.externalId, opts.externalId)));
  if (existing && existing.workspaceId !== opts.workspaceId) {
    return { ok: false, error: "This account is already connected to a different bot account." };
  }
  if (!existing?.active) {
    const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, opts.workspaceId));
    try {
      await assertWithinLimit(ws, "channels");
    } catch (e) {
      if (e instanceof LimitError) return { ok: false, error: e.message };
      throw e;
    }
  }
  const values = { name: opts.name, config: opts.config, secrets: encryptAll(opts.secrets), active: true };
  if (existing) {
    await db.update(schema.channels).set(values).where(eq(schema.channels.id, existing.id));
    return { ok: true, id: existing.id };
  }
  const [created] = await db
    .insert(schema.channels)
    .values({ workspaceId: opts.workspaceId, type: opts.type, externalId: opts.externalId, ...values })
    .returning();
  return { ok: true, id: created.id };
}
