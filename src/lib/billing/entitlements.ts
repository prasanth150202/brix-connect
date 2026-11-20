import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";

type Workspace = typeof schema.workspaces.$inferSelect;
export type Plan = typeof schema.plans.$inferSelect;

const DAY = 86_400_000;
/** Paid accounts keep working this long after a missed renewal. */
export const GRACE_DAYS = 7;

const UNLIMITED: schema.PlanLimits = { contacts: null, channels: null, members: null };
const ALL_FEATURES: schema.PlanFeatures = { ai: true, broadcasts: true, sequences: true, automations: true };

export type Entitlements = {
  /** false = subscription inactive: the bot is paused (the inbox still works). */
  ok: boolean;
  reason: string | null;
  plan: Plan | null;
  limits: schema.PlanLimits;
  features: schema.PlanFeatures;
  /** The white-label sells plans at all. If not, everything is unlimited. */
  billingEnabled: boolean;
};

export async function planFor(workspace: Pick<Workspace, "planId" | "whitelabelId">): Promise<{ plan: Plan | null; billingEnabled: boolean }> {
  const plans = await db
    .select()
    .from(schema.plans)
    .where(and(eq(schema.plans.whitelabelId, workspace.whitelabelId), eq(schema.plans.active, true)));
  if (plans.length === 0) return { plan: null, billingEnabled: false };
  const own = workspace.planId ? plans.find((p) => p.id === workspace.planId) : undefined;
  if (own) return { plan: own, billingEnabled: true };
  // An inactive/deleted plan still applies to accounts already on it.
  if (workspace.planId) {
    const [old] = await db.select().from(schema.plans).where(eq(schema.plans.id, workspace.planId));
    if (old) return { plan: old, billingEnabled: true };
  }
  return { plan: plans.find((p) => p.isDefault) ?? null, billingEnabled: true };
}

export async function getEntitlements(workspace: Workspace): Promise<Entitlements> {
  const { plan, billingEnabled } = await planFor(workspace);
  if (!billingEnabled) return { ok: true, reason: null, plan: null, limits: UNLIMITED, features: ALL_FEATURES, billingEnabled };
  if (!plan) {
    return { ok: false, reason: "Choose a plan to activate this account.", plan: null, limits: UNLIMITED, features: ALL_FEATURES, billingEnabled };
  }
  const base = { plan, limits: plan.limits, features: plan.features, billingEnabled };
  const now = Date.now();
  const periodEnd = workspace.currentPeriodEnd?.getTime() ?? null;

  if (plan.priceAmount === 0) return { ok: true, reason: null, ...base };
  switch (workspace.subscriptionStatus) {
    case "trialing":
      if (workspace.trialEndsAt && workspace.trialEndsAt.getTime() > now) return { ok: true, reason: null, ...base };
      return { ok: false, reason: "Your free trial has ended. Subscribe to keep the bot running.", ...base };
    case "active":
      if (periodEnd === null || periodEnd + GRACE_DAYS * DAY > now) return { ok: true, reason: null, ...base };
      return { ok: false, reason: "Your subscription has expired.", ...base };
    case "past_due":
      if (periodEnd !== null && periodEnd + GRACE_DAYS * DAY > now) return { ok: true, reason: null, ...base };
      return { ok: false, reason: "We couldn't collect your last payment. Update your payment to resume the bot.", ...base };
    case "cancelled":
      // Cancelled subscriptions keep working until the end of the paid period.
      if (periodEnd !== null && periodEnd > now) return { ok: true, reason: null, ...base };
      return { ok: false, reason: "Your subscription was cancelled.", ...base };
    default:
      return { ok: false, reason: "Subscribe to a plan to activate this account.", ...base };
  }
}

/* ---------------- Usage against limits ---------------- */

export async function usage(workspaceId: number) {
  const [row] = await db.execute<{ contacts: number; channels: number; members: number }>(sql`
    select
      (select count(*)::int from contacts where workspace_id = ${workspaceId}) as contacts,
      (select count(*)::int from channels where workspace_id = ${workspaceId} and active and type <> 'webchat') as channels,
      (select count(*)::int from workspace_members where workspace_id = ${workspaceId}) as members`);
  return row;
}

/** Throws a user-facing message if adding one more would exceed the plan. */
export async function assertWithinLimit(workspace: Workspace, kind: keyof schema.PlanLimits) {
  const ent = await getEntitlements(workspace);
  const limit = ent.limits[kind];
  if (limit === null) return;
  const used = (await usage(workspace.id))[kind];
  if (used >= limit) {
    const [one, many] = { contacts: ["contact", "contacts"], channels: ["connected channel", "connected channels"], members: ["team member", "team members"] }[kind];
    throw new LimitError(`Your ${ent.plan?.name ?? ""} plan allows ${limit} ${limit === 1 ? one : many}. Upgrade on the Billing page to add more.`);
  }
}

export async function assertFeature(workspace: Workspace, feature: keyof schema.PlanFeatures) {
  const ent = await getEntitlements(workspace);
  if (!ent.features[feature]) {
    const what = { ai: "AI replies", broadcasts: "Broadcasts", sequences: "Drip sequences", automations: "Triggers & actions" }[feature];
    throw new LimitError(`${what} aren't included in your ${ent.plan?.name ?? ""} plan. Upgrade on the Billing page.`);
  }
}

export class LimitError extends Error {}

/** Initial plan state for a new bot account: the default plan, with its trial if it has one. */
export async function initialBilling(whitelabelId: number) {
  const [plan] = await db
    .select()
    .from(schema.plans)
    .where(and(eq(schema.plans.whitelabelId, whitelabelId), eq(schema.plans.active, true), eq(schema.plans.isDefault, true)));
  if (!plan) return {};
  if (plan.priceAmount === 0) return { planId: plan.id, subscriptionStatus: "active" as const };
  if (plan.trialDays > 0)
    return { planId: plan.id, subscriptionStatus: "trialing" as const, trialEndsAt: new Date(Date.now() + plan.trialDays * DAY) };
  return { planId: plan.id, subscriptionStatus: "none" as const };
}

/** Count of live accounts per plan, for the admin plans list. */
export async function planUsageCounts(whitelabelId: number) {
  return db
    .select({ planId: schema.workspaces.planId, n: sql<number>`count(*)::int` })
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.whitelabelId, whitelabelId), ne(schema.workspaces.status, "cancelled")))
    .groupBy(schema.workspaces.planId);
}
