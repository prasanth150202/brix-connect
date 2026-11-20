import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Razorpay Subscriptions REST API (Basic auth with the reseller's key id and secret). */
const base = () => process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1";

type Creds = { keyId: string; keySecret: string };
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(creds: Creds, method: "GET" | "POST", path: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(`${base()}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64")}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: { description?: string } }) | null;
    if (!res.ok) return { ok: false, error: data?.error?.description ?? `Razorpay error ${res.status}` };
    return { ok: true, data: data as T };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Cheap authenticated call to check a key pair. */
export const verifyKeys = (creds: Creds) => call<{ items: unknown[] }>(creds, "GET", "/plans?count=1");

export function createPlan(
  creds: Creds,
  p: { name: string; description: string; amount: number; currency: string; interval: "monthly" | "yearly" },
) {
  return call<{ id: string }>(creds, "POST", "/plans", {
    period: p.interval,
    interval: 1,
    item: { name: p.name, amount: p.amount, currency: p.currency, description: p.description || undefined },
  });
}

export type RazorpaySubscription = {
  id: string;
  status: string;
  plan_id: string;
  current_start: number | null;
  current_end: number | null;
  short_url: string | null;
  notes: Record<string, string> | [];
};

export function createSubscription(creds: Creds, s: { planId: string; interval: "monthly" | "yearly"; notes: Record<string, string> }) {
  return call<RazorpaySubscription>(creds, "POST", "/subscriptions", {
    plan_id: s.planId,
    // Number of billing cycles: ten years either way.
    total_count: s.interval === "yearly" ? 10 : 120,
    quantity: 1,
    customer_notify: true,
    notes: s.notes,
  });
}

export function cancelSubscription(creds: Creds, id: string, atCycleEnd: boolean) {
  return call<RazorpaySubscription>(creds, "POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd });
}

/** X-Razorpay-Signature: hex HMAC-SHA256 of the raw body with the webhook secret. */
export function validWebhookSignature(rawBody: string, signature: string | null, webhookSecret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
