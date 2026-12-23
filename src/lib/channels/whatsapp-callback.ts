import "server-only";
import { timingSafeEqual } from "node:crypto";
import { derivedKey } from "@/lib/crypto";
import { publicBaseUrl } from "@/lib/env";

/**
 * Each WhatsApp business account gets its own unguessable callback URL, which we register with Meta on
 * connect. Customers may use a token from their own Meta app, whose app secret we don't have, so we can't
 * check Meta's signature for them: knowing this URL is the proof instead. The key is derived, not stored,
 * so every number on one account shares one URL (Meta keeps one override per account).
 */
export const callbackKey = (wabaId: string) => derivedKey(`whatsapp-callback:${wabaId}`);

export function validCallbackKey(wabaId: string, given: string): boolean {
  const a = Buffer.from(callbackKey(wabaId));
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The override to register with Meta, or null when this server has no public https address. */
export function callbackFor(wabaId: string): { url: string; verifyToken: string } | null {
  const base = publicBaseUrl();
  if (!base?.startsWith("https://")) return null;
  const key = callbackKey(wabaId);
  return { url: `${base}/api/webhooks/whatsapp/${encodeURIComponent(wabaId)}/${key}`, verifyToken: key };
}
