"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { verifyKeys } from "@/lib/billing/razorpay";

export type FormState = { error?: string; saved?: boolean } | undefined;

/* ---------------- Plans ---------------- */

const limit = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().int().min(0).max(10_000_000).nullable());

const planSchema = z.object({
  name: z.string().trim().min(1, "Name the plan").max(60),
  description: z.string().trim().max(300),
  price: z.coerce.number().min(0).max(10_000_000),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED", "SGD"]),
  interval: z.enum(["monthly", "yearly"]),
  trialDays: z.coerce.number().int().min(0).max(365),
  contacts: limit,
  channels: limit,
  members: limit,
  ai: z.boolean(),
  broadcasts: z.boolean(),
  sequences: z.boolean(),
  automations: z.boolean(),
  isDefault: z.boolean(),
  isPublic: z.boolean(),
});

export async function savePlan(planId: number | null, _: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAdmin("billing");
  const wl = session.whitelabel.id;
  const parsed = planSchema.safeParse({
    ...Object.fromEntries(form.entries()),
    ai: form.get("ai") === "on",
    broadcasts: form.get("broadcasts") === "on",
    sequences: form.get("sequences") === "on",
    automations: form.get("automations") === "on",
    isDefault: form.get("isDefault") === "on",
    isPublic: form.get("isPublic") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const priceAmount = Math.round(d.price * 100);
  if (priceAmount > 0 && priceAmount <= 100) return { error: "Paid plans must cost more than 1.00 (Razorpay's minimum)." };

  const values = {
    name: d.name,
    description: d.description,
    currency: d.currency,
    interval: d.interval,
    trialDays: d.trialDays,
    limits: { contacts: d.contacts, channels: d.channels, members: d.members },
    features: { ai: d.ai, broadcasts: d.broadcasts, sequences: d.sequences, automations: d.automations },
    isDefault: d.isDefault,
    isPublic: d.isPublic,
  };

  await db.transaction(async (tx) => {
    if (d.isDefault) await tx.update(schema.plans).set({ isDefault: false }).where(eq(schema.plans.whitelabelId, wl));
    if (planId) {
      const [existing] = await tx.select().from(schema.plans).where(and(eq(schema.plans.id, planId), eq(schema.plans.whitelabelId, wl)));
      if (!existing) return;
      // Price/currency/interval changes need a new plan at the payment provider.
      const priceChanged = existing.priceAmount !== priceAmount || existing.currency !== d.currency || existing.interval !== d.interval;
      await tx
        .update(schema.plans)
        .set({ ...values, priceAmount, ...(priceChanged ? { providerPlanId: null } : {}) })
        .where(eq(schema.plans.id, planId));
    } else {
      await tx.insert(schema.plans).values({ ...values, priceAmount, whitelabelId: wl });
    }
  });
  revalidatePath("/admin/plans");
  return { saved: true };
}

export async function setPlanActive(planId: number, active: boolean) {
  const { session } = await requireAdmin("billing");
  await db
    .update(schema.plans)
    .set({ active, ...(active ? {} : { isDefault: false }) })
    .where(and(eq(schema.plans.id, planId), eq(schema.plans.whitelabelId, session.whitelabel.id)));
  revalidatePath("/admin/plans");
}

/* ---------------- Payment provider ---------------- */

export async function saveRazorpay(_: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAdmin("billing");
  const keyId = String(form.get("keyId") ?? "").trim();
  const keySecret = String(form.get("keySecret") ?? "").trim();
  const webhookSecret = String(form.get("webhookSecret") ?? "").trim();
  if (!/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.test(keyId)) return { error: "The Key ID looks like rzp_live_… or rzp_test_…" };

  const [existing] = await db.select().from(schema.billingSettings).where(eq(schema.billingSettings.whitelabelId, session.whitelabel.id));
  if (!existing && (!keySecret || !webhookSecret)) return { error: "Enter the key secret and webhook secret." };
  if (keySecret) {
    const check = await verifyKeys({ keyId, keySecret });
    if (!check.ok) return { error: `Razorpay rejected these keys: ${check.error}` };
  }
  const values = {
    provider: "razorpay",
    keyId,
    keySecret: keySecret ? encrypt(keySecret) : existing!.keySecret,
    webhookSecret: webhookSecret ? encrypt(webhookSecret) : existing!.webhookSecret,
  };
  await db
    .insert(schema.billingSettings)
    .values({ whitelabelId: session.whitelabel.id, ...values })
    .onConflictDoUpdate({ target: schema.billingSettings.whitelabelId, set: values });
  revalidatePath("/admin/billing");
  return { saved: true };
}

/* ---------------- Per-account plan (manual billing) ---------------- */

const manualSchema = z.object({
  planId: z.coerce.number().int().min(0),
  status: z.enum(["none", "trialing", "active", "past_due", "cancelled"]),
  trialEndsAt: z.string().optional(),
  currentPeriodEnd: z.string().optional(),
});

export async function setWorkspaceBilling(workspaceId: number, _: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAdmin("billing");
  const parsed = manualSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.planId) {
    const [plan] = await db
      .select()
      .from(schema.plans)
      .where(and(eq(schema.plans.id, d.planId), eq(schema.plans.whitelabelId, session.whitelabel.id)));
    if (!plan) return { error: "Unknown plan." };
  }
  const date = (v?: string) => (v ? new Date(`${v}T23:59:59`) : null);
  if (d.status === "trialing" && !d.trialEndsAt) return { error: "Set when the trial ends." };
  await db
    .update(schema.workspaces)
    .set({
      planId: d.planId || null,
      subscriptionStatus: d.status,
      billingMode: "manual",
      trialEndsAt: date(d.trialEndsAt),
      currentPeriodEnd: date(d.currentPeriodEnd),
    })
    .where(and(eq(schema.workspaces.id, workspaceId), eq(schema.workspaces.whitelabelId, session.whitelabel.id)));
  revalidatePath(`/admin/workspaces/${workspaceId}`);
  return { saved: true };
}
