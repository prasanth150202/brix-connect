import "server-only";
import type { MessageContent } from "@/db/schema";
import { callJson, graphUrl, truncate, type ApiResult } from "./http";
import type { NormalizedEvent } from "./types";
import type { ParsedEvent } from "./whatsapp";

/** Facebook Messenger and Instagram Direct share Meta's Send API. */
type Platform = "messenger" | "instagram";

/* ---------------- Connecting ---------------- */

export async function verifyMessengerPage(pageId: string, pageToken: string) {
  const page = await callJson<{ id: string; name?: string }>(graphUrl(`${encodeURIComponent(pageId)}?fields=id,name`), { token: pageToken });
  if (!page.ok) return page;
  const sub = await subscribePage(pageId, pageToken);
  if (!sub.ok) return sub;
  return { ok: true as const, data: { pageName: page.data.name ?? "" } };
}

export async function verifyInstagram(pageId: string, pageToken: string) {
  const page = await callJson<{ instagram_business_account?: { id: string; username?: string } }>(
    graphUrl(`${encodeURIComponent(pageId)}?fields=instagram_business_account{id,username}`),
    { token: pageToken },
  );
  if (!page.ok) return page;
  const ig = page.data.instagram_business_account;
  if (!ig?.id) return { ok: false as const, error: "This Facebook Page has no Instagram professional account linked." };
  const sub = await subscribePage(pageId, pageToken);
  if (!sub.ok) return sub;
  return { ok: true as const, data: { igId: ig.id, username: ig.username ?? "" } };
}

async function subscribePage(pageId: string, pageToken: string) {
  const r = await callJson(
    graphUrl(`${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=messages,messaging_postbacks`),
    { method: "POST", token: pageToken, body: {} },
  );
  return r.ok ? r : { ok: false as const, error: `Subscribing the Page to webhooks failed: ${r.error}` };
}

/** Best-effort display name for a new contact. */
export async function fetchMetaProfile(platform: Platform, userId: string, pageToken: string): Promise<string | null> {
  const fields = platform === "instagram" ? "name,username" : "first_name,last_name";
  const r = await callJson<{ name?: string; username?: string; first_name?: string; last_name?: string }>(
    graphUrl(`${encodeURIComponent(userId)}?fields=${fields}`),
    { token: pageToken },
  );
  if (!r.ok) return null;
  const d = r.data;
  return d.name || [d.first_name, d.last_name].filter(Boolean).join(" ") || d.username || null;
}

/* ---------------- Sending ---------------- */

/** One of our messages can become several Send API calls (Messenger images have no captions). */
export function metaPayloads(platform: Platform, recipientId: string, c: MessageContent): Record<string, unknown>[] {
  const limit = platform === "instagram" ? 1000 : 2000;
  const quickReplies = c.buttons?.length
    ? c.buttons.slice(0, 13).map((b) => ({ content_type: "text", title: truncate(b.title, 20), payload: b.id }))
    : undefined;
  const wrap = (message: Record<string, unknown>) => ({ recipient: { id: recipientId }, messaging_type: "RESPONSE", message });

  if (c.type === "image" && c.url) {
    const image = { attachment: { type: "image", payload: { url: c.url, is_reusable: true } } };
    if (!c.caption) return [wrap({ ...image, ...(quickReplies ? { quick_replies: quickReplies } : {}) })];
    return [wrap(image), wrap({ text: truncate(c.caption, limit), ...(quickReplies ? { quick_replies: quickReplies } : {}) })];
  }
  const text = c.text ?? c.caption ?? c.url;
  if (!text) return [];
  return [wrap({ text: truncate(text, limit), ...(quickReplies ? { quick_replies: quickReplies } : {}) })];
}

export async function sendMeta(
  platform: Platform,
  pageId: string,
  pageToken: string,
  recipientId: string,
  c: MessageContent,
): Promise<ApiResult<{ id?: string }>> {
  const payloads = metaPayloads(platform, recipientId, c);
  if (!payloads.length) return { ok: false, error: "Nothing to send" };
  let lastId: string | undefined;
  for (const body of payloads) {
    const r = await callJson<{ message_id?: string }>(graphUrl(`${encodeURIComponent(pageId)}/messages`), { token: pageToken, body });
    if (!r.ok) return r;
    lastId = r.data.message_id;
  }
  return { ok: true, data: { id: lastId } };
}

/* ---------------- Receiving ---------------- */

type MessagingEvent = {
  sender?: { id: string };
  message?: {
    mid: string;
    text?: string;
    is_echo?: boolean;
    quick_reply?: { payload: string };
    attachments?: { type: string; payload?: { url?: string } }[];
  };
  postback?: { mid?: string; payload: string; title?: string };
};

/** Returns events plus which platform (object "page" = Messenger, "instagram" = Instagram). */
export function parseMetaMessagingWebhook(body: unknown): (ParsedEvent & { platform: Platform })[] {
  const b = body as { object?: string; entry?: { id: string; time?: number; messaging?: MessagingEvent[] }[] };
  const platform: Platform | null = b?.object === "page" ? "messenger" : b?.object === "instagram" ? "instagram" : null;
  if (!platform) return [];
  const out: (ParsedEvent & { platform: Platform })[] = [];
  for (const entry of b.entry ?? []) {
    for (const ev of entry.messaging ?? []) {
      const sender = ev.sender?.id;
      if (!sender || sender === entry.id) continue; // our own page/account
      let input: Extract<NormalizedEvent, { kind: "message" }>["input"] | null = null;
      let mid: string | undefined;
      if (ev.message && !ev.message.is_echo) {
        mid = ev.message.mid;
        if (ev.message.quick_reply) input = { kind: "button", buttonId: ev.message.quick_reply.payload, title: ev.message.text ?? "" };
        else if (ev.message.text) input = { kind: "text", text: ev.message.text };
        else if (ev.message.attachments?.length) {
          const a = ev.message.attachments[0];
          const t = a.type === "image" ? "image" : a.type === "video" ? "video" : a.type === "audio" ? "audio" : a.type === "file" ? "file" : "other";
          input = { kind: "media", mediaType: t, raw: { url: a.payload?.url, type: a.type } };
        }
      } else if (ev.postback) {
        mid = ev.postback.mid ?? `pb:${sender}:${entry.time ?? Date.now()}:${ev.postback.payload}`;
        input = { kind: "button", buttonId: ev.postback.payload, title: ev.postback.title ?? ev.postback.payload };
      }
      if (!input || !mid) continue;
      out.push({
        platform,
        channelExternalId: entry.id,
        contactKeySuffix: sender,
        providerEventId: `msg:${mid}`,
        event: { kind: "message", externalId: sender, providerMessageId: mid, input },
      });
    }
  }
  return out;
}
