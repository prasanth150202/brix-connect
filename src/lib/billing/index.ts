import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "@/lib/crypto";
import { cancelSubscription, createPlan, createSubscription, type RazorpaySubscription } from "./razorpay";

type Workspace = typeof schema.workspaces.$inferSelect;
type Plan = typeof schema.plans.$inferSelect;

export async function billingCreds(whitelabelId: number) {
  const [s] = await db.select().from(schema.billingSettings).where(eq(schema.billingSettings.whitelabelId, whitelabelId));
  if (!s) return null;
  return { keyId: s.keyId, keySecret: decrypt(s.keySecret), webhookSecret: decrypt(s.webhookSecret) };
}

/** Start a Razorpay subscription for a bot account. Returns the hosted payment link. */
export async function startCheckout(workspace: Workspace, plan: Plan): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (plan.whitelabelId !== workspace.whitelabelId || !plan.active) return { ok: false, error: "That plan isn't available." };
  if (plan.priceAmount === 0) return { ok: false, error: "Free plans don't need payment." };
  const creds = await billingCreds(workspace.whitelabelId);
  if (!creds) return { ok: false, error: "Online payments aren't set up yet. Please contact us to subscribe." };

  // Create the plan at Razorpay the first time anyone subscribes to it.
  let providerPlanId = plan.providerPlanId;
  if (!providerPlanId) {
    const created = await createPlan(creds, {
      name: plan.name,
      description: plan.description,
      amount: plan.priceAmount,
      currency: plan.currency,
      interval: plan.interval,
    });
    if (!created.ok) return { ok: false, error: `Razorpay: ${created.error}` };
    providerPlanId = created.data.id;
    await db.update(schema.plans).set({ providerPlanId }).where(eq(schema.plans.id, plan.id));
  }

  const sub = await createSubscription(creds, {
    planId: providerPlanId,
    interval: plan.interval,
    notes: { workspace_id: String(workspace.id), plan_id: String(plan.id) },
  });
  if (!sub.ok) return { ok: false, error: `Razorpay: ${sub.error}` };
  if (!sub.data.short_url) return { ok: false, error: "Razorpay didn't return a payment link." };
  // Status stays as-is until Razorpay confirms payment via webhook.
  await db
    .update(schema.workspaces)
    .set({ providerSubscriptionId: sub.data.id })
    .where(eq(schema.workspaces.id, workspace.id));
  return { ok: true, url: sub.data.short_url };
}

export async function cancelWorkspaceSubscription(workspace: Workspace): Promise<{ ok: boolean; error?: string }> {
  if (!workspace.providerSubscriptionId) return { ok: false, error: "There's no online subscription to cancel." };
  const creds = await billingCreds(workspace.whitelabelId);
  if (!creds) return { ok: false, error: "Online payments aren't set up." };
  // Cancel at the end of the paid period when there is one; otherwise right away.
  const atEnd = workspace.subscriptionStatus === "active" && !!workspace.currentPeriodEnd;
  const r = await cancelSubscription(creds, workspace.providerSubscriptionId, atEnd);
  if (!r.ok) return { ok: false, error: r.error };
  if (!atEnd) await db.update(schema.workspaces).set({ subscriptionStatus: "cancelled" }).where(eq(schema.workspaces.id, workspace.id));
  return { ok: true };
}

const STATUS_MAP: Record<string, (typeof schema.subscriptionStatus.enumValues)[number] | null> = {
  created: null,
  authenticated: null, // card/mandate authorised, first charge not yet taken
  active: "active",
  resumed: "active",
  pending: "past_due",
  halted: "past_due",
  paused: "cancelled",
  cancelled: "cancelled",
  completed: "cancelled",
  expired: "cancelled",
};

/** Apply a Razorpay subscription.* webhook to the matching bot account. */
export async function applySubscriptionEvent(whitelabelId: number, sub: RazorpaySubscription) {
  const notes = Array.isArray(sub.notes) ? {} : sub.notes;
  const workspaceId = Number(notes.workspace_id);
  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.whitelabelId, whitelabelId), eq(schema.workspaces.providerSubscriptionId, sub.id)));
  // Fall back to the notes we attached at checkout (e.g. the event raced our own update).
  const target =
    ws ??
    (Number.isSafeInteger(workspaceId)
      ? (await db.select().from(schema.workspaces).where(and(eq(schema.workspaces.id, workspaceId), eq(schema.workspaces.whitelabelId, whitelabelId))))[0]
      : undefined);
  if (!target) return false;
  // A newer subscription replaced this one; ignore events for the old one.
  if (target.providerSubscriptionId && target.providerSubscriptionId !== sub.id) return false;

  const status = STATUS_MAP[sub.status];
  const planId = Number(notes.plan_id);
  await db
    .update(schema.workspaces)
    .set({
      providerSubscriptionId: sub.id,
      billingMode: "provider",
      ...(status ? { subscriptionStatus: status } : {}),
      ...(sub.current_end ? { currentPeriodEnd: new Date(sub.current_end * 1000) } : {}),
      ...(status === "active" && Number.isSafeInteger(planId) && planId > 0 ? { planId } : {}),
    })
    .where(eq(schema.workspaces.id, target.id));
  return true;
}
