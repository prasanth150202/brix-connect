import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { getEntitlements, usage } from "@/lib/billing/entitlements";
import { limitLabel, limitPhrase, money, STATUS_LABEL } from "@/lib/billing/format";
import { Badge, Card, PageHeader } from "@/components/ui";
import { CancelButton, ChoosePlanButton } from "./buttons";

export const metadata: Metadata = { title: "Billing" };

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit === null ? 0 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  const tone = pct >= 100 ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-brand";
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted">
          {used.toLocaleString()} / {limitLabel(limit)}
        </span>
      </div>
      {limit !== null ? (
        <div className="mt-1.5 h-2 rounded-full bg-brand/10">
          <div className={`h-2 rounded-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export default async function BillingPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const ent = await getEntitlements(workspace);
  const wsId = String(workspace.id);

  if (!ent.billingEnabled) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Billing" />
        <Card>
          <p className="text-sm text-muted">This account has no usage limits. There&apos;s nothing to pay for here.</p>
        </Card>
      </div>
    );
  }

  const [used, plans] = await Promise.all([
    usage(workspace.id),
    db
      .select()
      .from(schema.plans)
      .where(and(eq(schema.plans.whitelabelId, workspace.whitelabelId), eq(schema.plans.active, true), eq(schema.plans.isPublic, true)))
      .orderBy(asc(schema.plans.priceAmount)),
  ]);
  const manage = canManage(role);
  const current = ent.plan;
  const liveSub = !!workspace.providerSubscriptionId && ["active", "past_due"].includes(workspace.subscriptionStatus);

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Billing" description="Your plan, usage and payments." />
      {!ent.ok ? (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          <strong>The bot is paused.</strong> {ent.reason} Your inbox still works.
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Current plan</p>
          <p className="mt-1 text-2xl font-semibold">{current?.name ?? "None"}</p>
          {current ? (
            <p className="text-sm text-muted">
              {money(current.priceAmount, current.currency)}
              {current.priceAmount ? ` per ${current.interval === "monthly" ? "month" : "year"}` : ""}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={ent.ok ? "green" : "red"}>{STATUS_LABEL[workspace.subscriptionStatus]}</Badge>
            {workspace.subscriptionStatus === "trialing" && workspace.trialEndsAt ? (
              <span className="text-muted">Trial ends {workspace.trialEndsAt.toLocaleDateString()}</span>
            ) : null}
            {workspace.currentPeriodEnd && workspace.subscriptionStatus !== "trialing" ? (
              <span className="text-muted">
                {workspace.subscriptionStatus === "cancelled" ? "Access until" : "Renews"} {workspace.currentPeriodEnd.toLocaleDateString()}
              </span>
            ) : null}
          </div>
          {liveSub && role === "owner" ? <CancelButton wsId={wsId} /> : null}
        </Card>
        <Card className="space-y-4">
          <p className="text-sm text-muted">Usage</p>
          <Meter label="Contacts" used={used.contacts} limit={ent.limits.contacts} />
          <Meter label="Channels" used={used.channels} limit={ent.limits.channels} />
          <Meter label="Team members" used={used.members} limit={ent.limits.members} />
        </Card>
      </div>

      <h2 className="text-lg font-semibold">Plans</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => {
          const isCurrent = current?.id === p.id && ent.ok;
          return (
            <div key={p.id} className={`flex flex-col rounded-xl border bg-surface p-5 ${isCurrent ? "border-brand ring-2 ring-brand/20" : "border-border"}`}>
              <p className="font-semibold">{p.name}</p>
              <p className="mt-1 text-2xl font-semibold">
                {money(p.priceAmount, p.currency)}
                {p.priceAmount ? <span className="text-sm font-normal text-muted">/{p.interval === "monthly" ? "mo" : "yr"}</span> : null}
              </p>
              {p.description ? <p className="mt-1 text-sm text-muted">{p.description}</p> : null}
              <ul className="mt-3 flex-1 space-y-1 text-sm">
                <li>{limitPhrase(p.limits.contacts, "contact", "contacts")}</li>
                <li>{limitPhrase(p.limits.channels, "channel", "channels")}</li>
                <li>{limitPhrase(p.limits.members, "team member", "team members")}</li>
                {p.features.ai ? <li>AI replies</li> : null}
                {p.features.broadcasts ? <li>Broadcasts</li> : null}
                {p.features.sequences ? <li>Drip sequences</li> : null}
                {p.features.automations ? <li>Triggers &amp; actions</li> : null}
                {p.trialDays ? <li className="text-green-700">{p.trialDays}-day free trial</li> : null}
              </ul>
              <div className="mt-4">
                {isCurrent ? (
                  <Badge tone="green">Your plan</Badge>
                ) : manage ? (
                  <ChoosePlanButton wsId={wsId} planId={p.id} label={p.priceAmount === 0 ? "Switch to free" : liveSub ? "Switch" : "Subscribe"} />
                ) : (
                  <span className="text-xs text-muted">Ask an account admin to change plans.</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">
        Payments are handled securely by Razorpay. After paying, this page updates automatically within a minute.
      </p>
    </div>
  );
}
