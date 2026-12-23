import "server-only";
import type { MessageContent } from "@/db/schema";
import { callJson, graphUrl, truncate, type ApiResult } from "./http";
import type { NormalizedEvent } from "./types";

/* ---------------- Connecting ---------------- */

/** `callback`: where Meta should send this account's messages, instead of the app's common URL. */
export async function verifyWhatsApp(phoneNumberId: string, wabaId: string, token: string, callback: { url: string; verifyToken: string } | null = null) {
  const info = await callJson<{ display_phone_number?: string; verified_name?: string }>(
    graphUrl(`${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`),
    { token },
  );
  if (!info.ok) return info;
  // Subscribe the token's app to the business account's webhooks.
  const sub = await callJson(graphUrl(`${encodeURIComponent(wabaId)}/subscribed_apps`), {
    method: "POST",
    token,
    body: callback ? { override_callback_uri: callback.url, verify_token: callback.verifyToken } : {},
  });
  if (!sub.ok) return { ok: false as const, error: `Number found, but subscribing to its webhooks failed: ${sub.error}` };
  return { ok: true as const, data: { displayPhone: info.data.display_phone_number ?? "", verifiedName: info.data.verified_name ?? "" } };
}

/** Subscribing again without an override sends the account's messages back to the app's common URL. */
export async function clearWhatsAppCallback(wabaId: string, token: string) {
  return callJson(graphUrl(`${encodeURIComponent(wabaId)}/subscribed_apps`), { method: "POST", token, body: {} });
}

/* ---------------- Sending ---------------- */

/* ---------------- Templates ---------------- */

/**
 * A template to send. `params` fill the body's {{1}}…; `header` fills a text header's {{1}};
 * `buttons` fill link buttons' {{1}} (index = the button's position among all the template's buttons).
 */
export type TemplateRef = {
  name: string;
  language: string;
  params: string[];
  header?: string;
  buttons?: { index: number; value: string }[];
};

export type MetaTemplate = {
  id?: string;
  name: string;
  language: string;
  status: string;
  category?: string;
  components?: { type: string; text?: string }[];
};

const MAX_TEMPLATE_PAGES = 20;

/** Every template on the business account. Follows Meta's paging cursor (never a URL it hands back). */
export async function fetchWhatsAppTemplates(wabaId: string, token: string): Promise<ApiResult<MetaTemplate[]>> {
  const all: MetaTemplate[] = [];
  let after = "";
  for (let page = 0; page < MAX_TEMPLATE_PAGES; page++) {
    const r = await callJson<{ data?: MetaTemplate[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      graphUrl(
        `${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,status,category,components&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`,
      ),
      { token },
    );
    if (!r.ok) return r;
    all.push(...(r.data.data ?? []));
    after = r.data.paging?.next ? (r.data.paging.cursors?.after ?? "") : "";
    if (!after) return { ok: true, data: all };
  }
  // Too many pages to be sure we have them all: report failure rather than a partial list.
  return { ok: false, error: "Too many templates to load in one go." };
}

export type CreatedTemplate = { id?: string; status?: string; category?: string };

/** Submit a new template for review. */
export function createWhatsAppTemplate(
  wabaId: string,
  token: string,
  t: { name: string; language: string; category: string; components: unknown[] },
): Promise<ApiResult<CreatedTemplate>> {
  return callJson<CreatedTemplate>(graphUrl(`${encodeURIComponent(wabaId)}/message_templates`), { token, body: t });
}

/** Replace an existing template's components (Meta re-reviews it). */
export function editWhatsAppTemplate(templateId: string, token: string, components: unknown[]): Promise<ApiResult<{ success?: boolean }>> {
  return callJson<{ success?: boolean }>(graphUrl(encodeURIComponent(templateId)), { token, body: { components } });
}

/** Delete one language of a template. */
export function deleteWhatsAppTemplate(wabaId: string, token: string, name: string, templateId: string): Promise<ApiResult<{ success?: boolean }>> {
  const q = new URLSearchParams({ hsm_id: templateId, name });
  return callJson<{ success?: boolean }>(graphUrl(`${encodeURIComponent(wabaId)}/message_templates?${q}`), { method: "DELETE", token });
}

/** Body text of a template and how many {{n}} variables it takes. */
export function templateBody(components: { type: string; text?: string }[] = []) {
  const body = components.find((c) => c.type === "BODY")?.text ?? "";
  const nums = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return { body, paramCount: nums.length ? Math.max(...nums) : 0 };
}

export function renderTemplate(body: string, params: string[]) {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? "");
}

/** Build the Cloud API message body for our content. */
export function whatsappPayload(to: string, c: MessageContent): Record<string, unknown> | null {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  const tpl = (c.raw as { template?: TemplateRef } | undefined)?.template;
  if (c.type === "template" && tpl) {
    const components: Record<string, unknown>[] = [];
    if (tpl.header !== undefined) components.push({ type: "header", parameters: [{ type: "text", text: tpl.header || "-" }] });
    if (tpl.params.length) components.push({ type: "body", parameters: tpl.params.map((p) => ({ type: "text", text: p || "-" })) });
    for (const b of tpl.buttons ?? []) {
      // The value is appended to the button's link, so it is URL-encoded.
      components.push({ type: "button", sub_type: "url", index: String(b.index), parameters: [{ type: "text", text: encodeURIComponent(b.value || "-") }] });
    }
    return {
      ...base,
      type: "template",
      template: { name: tpl.name, language: { code: tpl.language }, ...(components.length ? { components } : {}) },
    };
  }
  const buttons = c.buttons?.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: truncate(b.title, 20) } }));

  if ((c.type === "video" || c.type === "file" || c.type === "audio") && c.url) {
    const kind = c.type === "file" ? "document" : c.type;
    if (kind === "audio") return { ...base, type: "audio", audio: { link: c.url } };
    if (buttons?.length) {
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          header: { type: kind, [kind]: { link: c.url } },
          body: { text: truncate(c.caption || "Choose an option:", 1024) },
          action: { buttons },
        },
      };
    }
    return { ...base, type: kind, [kind]: { link: c.url, ...(c.caption ? { caption: truncate(c.caption, 1024) } : {}) } };
  }

  if (c.type === "image" && c.url) {
    if (buttons?.length) {
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          header: { type: "image", image: { link: c.url } },
          body: { text: truncate(c.caption || "Choose an option:", 1024) },
          action: { buttons },
        },
      };
    }
    return { ...base, type: "image", image: { link: c.url, ...(c.caption ? { caption: truncate(c.caption, 1024) } : {}) } };
  }

  const text = c.text ?? c.caption ?? (c.url ? c.url : "");
  if (!text) return null;
  if (c.buttons && c.buttons.length > 3) {
    // More than three choices: one "Choose" button that opens a list (max 10 rows, 24 characters each).
    const rows = c.buttons.slice(0, 10).map((b) => ({ id: b.id, title: truncate(b.title, 24) }));
    return {
      ...base,
      type: "interactive",
      interactive: { type: "list", body: { text: truncate(text, 1024) }, action: { button: "Choose", sections: [{ title: "Options", rows }] } },
    };
  }
  if (buttons?.length) {
    return { ...base, type: "interactive", interactive: { type: "button", body: { text: truncate(text, 1024) }, action: { buttons } } };
  }
  return { ...base, type: "text", text: { body: truncate(text, 4096), preview_url: true } };
}

export async function sendWhatsApp(phoneNumberId: string, token: string, to: string, c: MessageContent): Promise<ApiResult<{ id?: string }>> {
  const body = whatsappPayload(to, c);
  if (!body) return { ok: false, error: "Nothing to send" };
  const r = await callJson<{ messages?: { id: string }[] }>(graphUrl(`${encodeURIComponent(phoneNumberId)}/messages`), { token, body });
  return r.ok ? { ok: true, data: { id: r.data.messages?.[0]?.id } } : r;
}

/* ---------------- Receiving ---------------- */

type WaMessage = {
  from: string;
  id: string;
  type: string;
  text?: { body: string };
  interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
  button?: { payload: string; text: string };
  image?: { caption?: string; id: string };
  video?: { caption?: string; id: string };
  document?: { caption?: string; id: string; filename?: string };
  audio?: { id: string };
  sticker?: { id: string };
  location?: { latitude: number; longitude: number; name?: string };
};
type WaValue = {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: { id: string; status: string; recipient_id: string; errors?: { title?: string; message?: string; code?: number }[] }[];
};

export type ParsedEvent = { channelExternalId: string; contactKeySuffix: string; providerEventId: string; event: NormalizedEvent };

export function parseWhatsAppWebhook(body: unknown): ParsedEvent[] {
  const out: ParsedEvent[] = [];
  const entries = (body as { entry?: { changes?: { field?: string; value?: WaValue }[] }[] })?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      const phoneNumberId = v?.metadata?.phone_number_id;
      if (!v || !phoneNumberId) continue;

      for (const m of v.messages ?? []) {
        const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
        out.push({
          channelExternalId: phoneNumberId,
          contactKeySuffix: m.from,
          providerEventId: `msg:${m.id}`,
          event: { kind: "message", externalId: m.from, profileName: name, phone: `+${m.from}`, providerMessageId: m.id, input: inputOf(m) },
        });
      }
      for (const s of v.statuses ?? []) {
        if (!["sent", "delivered", "read", "failed"].includes(s.status)) continue;
        const err = s.errors?.[0];
        out.push({
          channelExternalId: phoneNumberId,
          contactKeySuffix: s.recipient_id,
          providerEventId: `status:${s.id}:${s.status}`,
          event: {
            kind: "status",
            providerMessageId: s.id,
            status: s.status as "sent" | "delivered" | "read" | "failed",
            error: err ? `${err.message || err.title || "Failed"}${err.code ? ` (code ${err.code})` : ""}` : undefined,
          },
        });
      }
    }
  }
  return out;
}

function inputOf(m: WaMessage): Extract<NormalizedEvent, { kind: "message" }>["input"] {
  switch (m.type) {
    case "text":
      return { kind: "text", text: m.text?.body ?? "" };
    case "interactive": {
      const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return r ? { kind: "button", buttonId: r.id, title: r.title } : { kind: "text", text: "" };
    }
    case "button": // quick-reply button on a template message
      return { kind: "button", buttonId: m.button?.payload ?? "", title: m.button?.text ?? "" };
    case "image":
      return { kind: "media", mediaType: "image", caption: m.image?.caption, raw: { mediaId: m.image?.id } };
    case "video":
      return { kind: "media", mediaType: "video", caption: m.video?.caption, raw: { mediaId: m.video?.id } };
    case "document":
      return { kind: "media", mediaType: "file", caption: m.document?.caption ?? m.document?.filename, raw: { mediaId: m.document?.id } };
    case "audio":
      return { kind: "media", mediaType: "audio", raw: { mediaId: m.audio?.id } };
    case "sticker":
      return { kind: "media", mediaType: "sticker", raw: { mediaId: m.sticker?.id } };
    case "location":
      return {
        kind: "media",
        mediaType: "location",
        caption: m.location?.name,
        raw: { latitude: m.location?.latitude, longitude: m.location?.longitude },
      };
    default:
      return { kind: "media", mediaType: "other", raw: { type: m.type } };
  }
}
