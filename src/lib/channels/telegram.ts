import "server-only";
import type { MessageContent } from "@/db/schema";
import { callJson, truncate, type ApiResult } from "./http";
import type { NormalizedEvent } from "./types";

const api = (token: string, method: string) => `${process.env.TELEGRAM_API_BASE || "https://api.telegram.org"}/bot${token}/${method}`;

/* ---------------- Connecting ---------------- */

export async function telegramGetMe(token: string) {
  const r = await callJson<{ result: { id: number; username?: string; first_name?: string } }>(api(token, "getMe"));
  return r.ok ? { ok: true as const, data: r.data.result } : r;
}

export async function telegramSetWebhook(token: string, url: string, secret: string) {
  return callJson(api(token, "setWebhook"), {
    body: { url, secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: true },
  });
}

export async function telegramDeleteWebhook(token: string) {
  return callJson(api(token, "deleteWebhook"), { body: {} });
}

export async function telegramAnswerCallback(token: string, callbackQueryId: string) {
  return callJson(api(token, "answerCallbackQuery"), { body: { callback_query_id: callbackQueryId } });
}

/* ---------------- Sending ---------------- */

export function telegramRequest(chatId: string, c: MessageContent): { method: string; body: Record<string, unknown> } | null {
  // One button per row reads best on phones. callback_data is limited to 64 bytes.
  const reply_markup = c.buttons?.length
    ? { inline_keyboard: c.buttons.map((b) => [{ text: b.title, callback_data: b.id.slice(0, 64) }]) }
    : undefined;
  if (c.type === "image" && c.url) {
    return {
      method: "sendPhoto",
      body: { chat_id: chatId, photo: c.url, ...(c.caption ? { caption: truncate(c.caption, 1024) } : {}), ...(reply_markup ? { reply_markup } : {}) },
    };
  }
  if ((c.type === "video" || c.type === "audio" || c.type === "file") && c.url) {
    const [method, field] = c.type === "video" ? ["sendVideo", "video"] : c.type === "audio" ? ["sendAudio", "audio"] : ["sendDocument", "document"];
    return {
      method,
      body: { chat_id: chatId, [field]: c.url, ...(c.caption ? { caption: truncate(c.caption, 1024) } : {}), ...(reply_markup ? { reply_markup } : {}) },
    };
  }
  const text = c.text ?? c.caption ?? c.url;
  if (!text) return null;
  return { method: "sendMessage", body: { chat_id: chatId, text: truncate(text, 4096), ...(reply_markup ? { reply_markup } : {}) } };
}

export async function sendTelegram(token: string, chatId: string, c: MessageContent): Promise<ApiResult<{ id?: string }>> {
  const req = telegramRequest(chatId, c);
  if (!req) return { ok: false, error: "Nothing to send" };
  const r = await callJson<{ result?: { message_id: number } }>(api(token, req.method), { body: req.body });
  return r.ok ? { ok: true, data: { id: r.data.result ? String(r.data.result.message_id) : undefined } } : r;
}

/* ---------------- Receiving ---------------- */

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };
type TgMessage = {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  photo?: unknown[];
  video?: unknown;
  voice?: unknown;
  audio?: unknown;
  document?: { file_name?: string };
  sticker?: unknown;
  location?: { latitude: number; longitude: number };
  reply_markup?: { inline_keyboard?: { text: string; callback_data?: string }[][] };
};
type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: TgMessage };
};

const nameOf = (u?: TgUser) => (u ? [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || "" : "");

export function parseTelegramUpdate(body: unknown): { contactKeySuffix: string; providerEventId: string; event: NormalizedEvent } | null {
  const u = body as TgUpdate;
  if (typeof u?.update_id !== "number") return null;

  if (u.callback_query) {
    const q = u.callback_query;
    const chatId = q.message?.chat.id ?? q.from.id;
    const data = q.data ?? "";
    const title =
      q.message?.reply_markup?.inline_keyboard?.flat().find((b) => b.callback_data === data)?.text ?? data;
    return {
      contactKeySuffix: String(chatId),
      providerEventId: `update:${u.update_id}`,
      event: {
        kind: "message",
        externalId: String(chatId),
        profileName: nameOf(q.from),
        providerMessageId: `cb:${q.id}`,
        input: { kind: "button", buttonId: data, title },
        callbackQueryId: q.id,
      },
    };
  }

  const m = u.message;
  if (!m || m.chat.type !== "private") return null; // groups/channels aren't supported
  let input: Extract<NormalizedEvent, { kind: "message" }>["input"];
  if (m.text !== undefined) input = { kind: "text", text: m.text };
  else if (m.photo) input = { kind: "media", mediaType: "image", caption: m.caption };
  else if (m.video) input = { kind: "media", mediaType: "video", caption: m.caption };
  else if (m.voice || m.audio) input = { kind: "media", mediaType: "audio" };
  else if (m.document) input = { kind: "media", mediaType: "file", caption: m.caption ?? m.document.file_name };
  else if (m.sticker) input = { kind: "media", mediaType: "sticker" };
  else if (m.location) input = { kind: "media", mediaType: "location", raw: m.location };
  else input = { kind: "media", mediaType: "other" };

  return {
    contactKeySuffix: String(m.chat.id),
    providerEventId: `update:${u.update_id}`,
    event: { kind: "message", externalId: String(m.chat.id), profileName: nameOf(m.from), providerMessageId: String(m.message_id), input },
  };
}
