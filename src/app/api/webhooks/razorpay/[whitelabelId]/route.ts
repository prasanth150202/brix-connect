import { NextResponse } from "next/server";
import { billingCreds, applySubscriptionEvent } from "@/lib/billing";
import { validWebhookSignature, type RazorpaySubscription } from "@/lib/billing/razorpay";

/**
 * Each reseller sets this URL as a webhook in their Razorpay dashboard
 * (subscription.* events), with the same webhook secret they saved in Brix.
 */
export async function POST(request: Request, { params }: { params: Promise<{ whitelabelId: string }> }) {
  const { whitelabelId } = await params;
  const wlId = Number(whitelabelId);
  if (!Number.isSafeInteger(wlId)) return new Response("Not found", { status: 404 });
  const creds = await billingCreds(wlId);
  if (!creds) return new Response("Not configured", { status: 404 });

  const raw = await request.text();
  if (!validWebhookSignature(raw, request.headers.get("x-razorpay-signature"), creds.webhookSecret)) {
    return new Response("Invalid signature", { status: 401 });
  }
  const event = JSON.parse(raw) as { event?: string; payload?: { subscription?: { entity?: RazorpaySubscription } } };
  const sub = event.payload?.subscription?.entity;
  if (event.event?.startsWith("subscription.") && sub?.id) {
    // Applying the same state twice is harmless, so retried deliveries are safe.
    await applySubscriptionEvent(wlId, sub);
  }
  return NextResponse.json({ ok: true });
}
