"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { cancelWorkspaceSubscription, startCheckout } from "@/lib/billing";

export async function choosePlan(wsId: string, planId: number): Promise<{ error: string } | undefined> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "Only account owners and admins can change the plan." };
  const [plan] = await db
    .select()
    .from(schema.plans)
    .where(
      and(
        eq(schema.plans.id, planId),
        eq(schema.plans.whitelabelId, workspace.whitelabelId),
        eq(schema.plans.active, true),
        eq(schema.plans.isPublic, true),
      ),
    );
  if (!plan) return { error: "That plan isn't available." };

  const hasLiveSubscription =
    !!workspace.providerSubscriptionId && (workspace.subscriptionStatus === "active" || workspace.subscriptionStatus === "past_due");
  if (hasLiveSubscription) {
    return { error: "To switch plans, cancel your current subscription first. It stays active until the end of the paid period." };
  }

  if (plan.priceAmount === 0) {
    await db
      .update(schema.workspaces)
      .set({ planId: plan.id, subscriptionStatus: "active", billingMode: "provider", currentPeriodEnd: null, trialEndsAt: null })
      .where(eq(schema.workspaces.id, workspace.id));
    revalidatePath(`/app/${workspace.id}`, "layout");
    return;
  }

  // Start a trial instead of charging when the plan has one and this account never trialled.
  if (plan.trialDays > 0 && workspace.subscriptionStatus === "none" && !workspace.trialEndsAt) {
    await db
      .update(schema.workspaces)
      .set({ planId: plan.id, subscriptionStatus: "trialing", trialEndsAt: new Date(Date.now() + plan.trialDays * 86_400_000) })
      .where(eq(schema.workspaces.id, workspace.id));
    revalidatePath(`/app/${workspace.id}`, "layout");
    return;
  }

  const r = await startCheckout(workspace, plan);
  if (!r.ok) return { error: r.error };
  redirect(r.url);
}

export async function cancelSubscription(wsId: string): Promise<{ error?: string; ok?: boolean }> {
  const { workspace, role } = await requireWorkspace(wsId);
  if (role !== "owner") return { error: "Only the account owner can cancel the subscription." };
  const r = await cancelWorkspaceSubscription(workspace);
  revalidatePath(`/app/${workspace.id}/billing`);
  return r.ok ? { ok: true } : { error: r.error };
}
