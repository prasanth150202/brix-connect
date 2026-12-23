"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireManager } from "@/lib/auth";
import { secretOf } from "@/lib/crypto";
import { upsertChannel } from "@/lib/channels/connect";
import { connectInstagramAccount, connectMessengerPage } from "@/lib/channels/meta-login";
import { telegramDeleteWebhook, telegramGetMe, telegramSetWebhook } from "@/lib/channels/telegram";
import { clearWhatsAppCallback, verifyWhatsApp } from "@/lib/channels/whatsapp";
import { callbackFor } from "@/lib/channels/whatsapp-callback";
import { publicBaseUrl } from "@/lib/env";

export type ConnectState = { error?: string; connected?: string } | undefined;

const manager = (wsId: string) => requireManager(wsId, "manage channels");

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const idLike = z.string().regex(/^[0-9]{5,30}$/, "IDs are numbers, e.g. 123456789012345");
const tokenLike = z.string().min(20, "That token looks too short").max(1000);

export async function connectWhatsApp(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({ phoneNumberId: idLike, wabaId: idLike, accessToken: tokenLike })
    .safeParse({ phoneNumberId: field(form, "phoneNumberId"), wabaId: field(form, "wabaId"), accessToken: field(form, "accessToken") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { phoneNumberId, wabaId, accessToken } = parsed.data;

  const check = await verifyWhatsApp(phoneNumberId, wabaId, accessToken, callbackFor(wabaId));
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
  const r = await connectMessengerPage(workspace.id, parsed.data.pageId, parsed.data.pageAccessToken);
  if (!r.ok) return { error: `Meta rejected these details: ${r.error}` };
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: r.label };
}

export async function connectInstagram(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const parsed = z
    .object({ pageId: idLike, pageAccessToken: tokenLike })
    .safeParse({ pageId: field(form, "pageId"), pageAccessToken: field(form, "pageAccessToken") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const r = await connectInstagramAccount(workspace.id, parsed.data.pageId, parsed.data.pageAccessToken);
  if (!r.ok) return { error: `Meta rejected these details: ${r.error}` };
  revalidatePath(`/app/${workspace.id}/channels`);
  return { connected: r.label };
}

export async function connectTelegram(wsId: string, _: ConnectState, form: FormData): Promise<ConnectState> {
  const { workspace } = await manager(wsId);
  const botToken = field(form, "botToken");
  if (!/^[0-9]{5,15}:[A-Za-z0-9_-]{30,50}$/.test(botToken)) return { error: "That doesn't look like a bot token from @BotFather." };

  const me = await telegramGetMe(botToken);
  if (!me.ok) return { error: `Telegram rejected the token: ${me.error}` };
  const base = publicBaseUrl();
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
  if (channel.type === "whatsapp" && channel.active && channel.config.wabaId) {
    // Numbers on one business account share the private callback: release it with the last one.
    const wabaId = String(channel.config.wabaId);
    const [sibling] = await db
      .select({ id: schema.channels.id })
      .from(schema.channels)
      .where(
        and(
          eq(schema.channels.type, "whatsapp"),
          eq(schema.channels.active, true),
          ne(schema.channels.id, channel.id),
          sql`${schema.channels.config}->>'wabaId' = ${wabaId}`,
        ),
      )
      .limit(1);
    try {
      if (!sibling) await clearWhatsAppCallback(wabaId, secretOf(channel, "accessToken"));
    } catch {
      /* best effort */
    }
  }
  await db.update(schema.channels).set({ active: false, secrets: {} }).where(eq(schema.channels.id, channel.id));
  revalidatePath(`/app/${workspace.id}/channels`);
}
