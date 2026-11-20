import "server-only";
import type { schema } from "@/db";
import { secretOf } from "@/lib/crypto";
import { sendMeta } from "./meta";
import { sendTelegram } from "./telegram";
import { sendWhatsApp } from "./whatsapp";

type Channel = typeof schema.channels.$inferSelect;
type Contact = typeof schema.contacts.$inferSelect;

export type DeliveryResult = { ok: true; channelMessageId?: string } | { ok: false; error: string };

/** Send a stored message out on its channel. */
export async function deliver(channel: Channel, contact: Contact, content: schema.MessageContent): Promise<DeliveryResult> {
  if (!channel.active) return { ok: false, error: "Channel is disconnected" };
  if (content.type === "event") return { ok: true }; // internal notes never leave the platform
  try {
    let r;
    switch (channel.type) {
      case "webchat":
        // The widget reads messages from our database over SSE; nothing to push.
        return { ok: true };
      case "whatsapp":
        r = await sendWhatsApp(channel.externalId!, secretOf(channel, "accessToken"), contact.externalId, content);
        break;
      case "messenger":
        r = await sendMeta("messenger", channel.externalId!, secretOf(channel, "pageAccessToken"), contact.externalId, content);
        break;
      case "instagram":
        r = await sendMeta("instagram", String(channel.config.pageId), secretOf(channel, "pageAccessToken"), contact.externalId, content);
        break;
      case "telegram":
        r = await sendTelegram(secretOf(channel, "botToken"), contact.externalId, content);
        break;
      default:
        return { ok: false, error: `${channel.type} sending is not available yet` };
    }
    return r.ok ? { ok: true, channelMessageId: r.data.id } : { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
