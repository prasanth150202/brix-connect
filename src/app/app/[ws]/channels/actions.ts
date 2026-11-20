"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertWithinLimit, LimitError } from "@/lib/billing/entitlements";
import { canManage, requireWorkspace } from "@/lib/auth";
import { encryptAll, secretOf } from "@/lib/crypto";
import { verifyInstagram, verifyMessengerPage } from "@/lib/channels/meta";
import { telegramDeleteWebhook, telegramGetMe, telegramSetWebhook } from "@/lib/channels/telegram";
import { verifyWhatsApp } from "@/lib/channels/whatsapp";

export type ConnectState = { error?: string; connected?: string } | undefined;
type ChannelType = (typeof schema.channelType.enumValues)[number];

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("You don't have permission to manage channels.");
  return access;
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const idLike = z.string().regex(/^[0-9]{5,30}$/, "IDs are numbers, e.g. 123456789012345");
const tokenLike = z.string().min(20, "That token looks too short").max(1000);

/**
 * Create or refresh a channel. A provider account (number, page, bot) can belong to
 * one bot account only.
 */
async function upsertChannel(opts: {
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

export async function connectWhatsApp(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({ phoneNumberId: idLike, wabaId: idLike, accessToken: tokenLike })
    .safeParse({ phoneNumberId: field(form, "phoneNumberId"), wabaId: field(form, "wabaId"), accessToken: field(form, "accessToken") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { phoneNumberId, wabaId, accessToken } = parsed.data;

  const check = await verifyWhatsApp(phoneNumberId, wabaId, accessToken);
  if (!check.ok) return { error: `Meta rejected these details: ${check.error}` };
  const label = check.data.verifiedName ? `${check.data.verifiedName} (${check.data.displayPhone})` : check.data.displayPhone || phoneNumberId;
  const r = await upsertChannel({
    workspaceId: workspace.id,
    type: "whatsapp",
    externalId: phoneNumberId,
    name: label,
    config: { wabaId, displayPhone: check.data.displayPhone, verifiedName: check.data.verifiedName },
    secrets: { accessToken },
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: label };
}

export async function connectMessenger(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({ pageId: idLike, pageAccessToken: tokenLike })
    .safeParse({ pageId: field(form, "pageId"), pageAccessToken: field(form, "pageAccessToken") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const check = await verifyMessengerPage(parsed.data.pageId, parsed.data.pageAccessToken);
  if (!check.ok) return { error: `Meta rejected these details: ${check.error}` };
  const label = check.data.pageName || parsed.data.pageId;
  const r = await upsertChannel({
    workspaceId: workspace.id,
    type: "messenger",
    externalId: parsed.data.pageId,
    name: label,
    config: { pageName: check.data.pageName },
    secrets: { pageAccessToken: parsed.data.pageAccessToken },
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: label };
}

export async function connectInstagram(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({ pageId: idLike, pageAccessToken: tokenLike })
    .safeParse({ pageId: field(form, "pageId"), pageAccessToken: field(form, "pageAccessToken") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const check = await verifyInstagram(parsed.data.pageId, parsed.data.pageAccessToken);
  if (!check.ok) return { error: `Meta rejected these details: ${check.error}` };
  const label = check.data.username ? `@${check.data.username}` : check.data.igId;
  const r = await upsertChannel({
    workspaceId: workspace.id,
    type: "instagram",
    externalId: check.data.igId,
    name: label,
    config: { pageId: parsed.data.pageId, username: check.data.username },
    secrets: { pageAccessToken: parsed.data.pageAccessToken },
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: label };
}

export async function connectTelegram(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const botToken = field(form, "botToken");
  if (!/^[0-9]{5,15}:[A-Za-z0-9_-]{30,50}$/.test(botToken)) return { error: "That doesn't look like a bot token from @BotFather." };

  const me = await telegramGetMe(botToken);
  if (!me.ok) return { error: `Telegram rejected the token: ${me.error}` };
  const base = process.env.PUBLIC_BASE_URL;
  if (!base) return { error: "PUBLIC_BASE_URL is not configured on the server." };

  const webhookSecret = randomBytes(24).toString("base64url");
  const label = me.data.username ? `@${me.data.username}` : me.data.first_name || String(me.data.id);
  const r = await upsertChannel({
    workspaceId: workspace.id,
    type: "telegram",
    externalId: String(me.data.id),
    name: label,
    config: { username: me.data.username ?? "" },
    secrets: { botToken, webhookSecret },
  });
  if (!r.ok) return { error: r.error };

  const hook = await telegramSetWebhook(botToken, `${base.replace(/\/$/, "")}/api/webhooks/telegram/${r.id}`, webhookSecret);
  if (!hook.ok) {
    await db.update(schema.channels).set({ active: false }).where(eq(schema.channels.id, r.id));
    return { error: `Telegram couldn't register our webhook (it needs a public https URL): ${hook.error}` };
  }
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: label };
}

export async function disconnectChannel(wsId: string, channelId: number) {
  const { workspace } = await manager(wsId);
  const [channel] = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.id, channelId), eq(schema.channels.workspaceId, workspace.id)));
  if (!channel || channel.type === "webchat") return;
  if (channel.type === "telegram") {
    try {
      await telegramDeleteWebhook(secretOf(channel, "botToken"));
    } catch {
      /* best effort */
    }
  }
  await db.update(schema.channels).set({ active: false, secrets: {} }).where(eq(schema.channels.id, channel.id));
  revalidatePath(`/app/${workspace.id}/channels`);
}
