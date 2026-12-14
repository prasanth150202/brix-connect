import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { and, arrayContains, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { isPrivateAddress } from "./ip-guard";
import { PermanentJobError, schedule } from "./jobs";
import { safePost } from "./safe-post";

export const WEBHOOK_EVENTS: { id: schema.WebhookEvent; label: string }[] = [
  { id: "contact.created", label: "New contact" },
  { id: "message.received", label: "Message received" },
  { id: "tag.added", label: "Tag added" },
  { id: "tag.removed", label: "Tag removed" },
  { id: "field.changed", label: "Field changed" },
  { id: "conversation.handed_over", label: "Chat handed to a human" },
  { id: "booking.created", label: "Appointment booked" },
  { id: "booking.cancelled", label: "Appointment cancelled" },
  { id: "order.created", label: "Order placed" },
  { id: "order.paid", label: "Order paid" },
  { id: "order.updated", label: "Order status or discount changed" },
];

type Contact = typeof schema.contacts.$inferSelect;

/** Public shape of a contact in webhooks and the API. */
export function contactJson(c: Contact, tags?: string[]) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    channel: c.channelType,
    // Webchat ids are hashed visitor tokens: not useful outside, so not exposed.
    channel_user_id: c.channelType === "webchat" ? null : c.externalId,
    subscribed: c.subscribed,
    fields: c.fields,
    ...(tags ? { tags } : {}),
    created_at: c.createdAt.toISOString(),
    last_interaction_at: c.lastInteractionAt?.toISOString() ?? null,
  };
}

/** Cheap check so callers can skip building payloads nobody receives. */
export async function hasWebhookFor(workspaceId: number, event: schema.WebhookEvent): Promise<boolean> {
  const [ep] = await db
    .select({ id: schema.webhookEndpoints.id })
    .from(schema.webhookEndpoints)
    .where(
      and(
        eq(schema.webhookEndpoints.workspaceId, workspaceId),
        eq(schema.webhookEndpoints.active, true),
        arrayContains(schema.webhookEndpoints.events, [event]),
      ),
    )
    .limit(1);
  return !!ep;
}

/** Queue a delivery to every endpoint subscribed to this event. Never throws. */
export async function dispatchWebhook(workspaceId: number, event: schema.WebhookEvent, data: Record<string, unknown>) {
  try {
    const endpoints = await db
      .select({ id: schema.webhookEndpoints.id })
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.workspaceId, workspaceId),
          eq(schema.webhookEndpoints.active, true),
          arrayContains(schema.webhookEndpoints.events, [event]),
        ),
      );
    for (const ep of endpoints) {
      await schedule({
        type: "webhook.deliver",
        workspaceId,
        payload: { endpointId: ep.id, body: { id: randomUUID(), event, created_at: new Date().toISOString(), workspace_id: workspaceId, data } },
      });
    }
  } catch (e) {
    console.error("[webhooks] dispatch failed", e);
  }
}

/* ---------------- Delivery ---------------- */

/**
 * Webhook URLs come from customers: in production only public https hosts are allowed,
 * so a webhook can't be used to reach internal services.
 */
export async function assertDeliverableUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (process.env.NODE_ENV !== "production") {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("URL must be http(s)");
    return url;
  }
  if (url.protocol !== "https:") throw new Error("Webhook URLs must use https");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("Webhook URL points to a private network address");
  return url;
}

/** Job handler. Throwing makes the job retry with backoff. */
export async function deliverWebhook(payload: { endpointId: number; body: Record<string, unknown> }) {
  const [ep] = await db.select().from(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.id, payload.endpointId));
  if (!ep || !ep.active) return;
  const json = JSON.stringify(payload.body);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", decrypt(ep.secret)).update(`${timestamp}.${json}`).digest("hex");

  let status: string;
  try {
    const url = await assertDeliverableUrl(ep.url);
    const code = await safePost(
      url,
      {
        "content-type": "application/json",
        "user-agent": "BrixConnect-Webhooks/1",
        "x-brix-event": String(payload.body.event),
        "x-brix-delivery": String(payload.body.id),
        "x-brix-signature": `t=${timestamp},v1=${signature}`,
      },
      json,
      { timeoutMs: 10_000, allowPrivate: process.env.NODE_ENV !== "production" },
    );
    status = `${code}`;
    await db.update(schema.webhookEndpoints).set({ lastStatus: status, lastDeliveryAt: new Date() }).where(eq(schema.webhookEndpoints.id, ep.id));
    if (code >= 200 && code < 300) return;
    // 4xx (other than "slow down") and redirects mean the endpoint is misconfigured; retrying only adds load.
    const retryable = code >= 500 || code === 408 || code === 429;
    const err = `Endpoint answered ${code}`;
    throw retryable ? new Error(err) : new PermanentJobError(err);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(schema.webhookEndpoints).set({ lastStatus: msg.slice(0, 200), lastDeliveryAt: new Date() }).where(eq(schema.webhookEndpoints.id, ep.id));
    throw e;
  }
}
