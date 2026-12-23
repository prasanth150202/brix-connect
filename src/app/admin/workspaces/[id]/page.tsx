import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDate } from "@/lib/dates";
import { requireAdmin } from "@/lib/auth";
import { getEntitlements, usage } from "@/lib/billing/entitlements";
import { limitLabel, money, STATUS_LABEL } from "@/lib/billing/format";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ManualBillingForm } from "./manual-form";

export const metadata: Metadata = { title: "Manage account" };

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export default async function ManageWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session } = await requireAdmin("billing");
  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.id, Number(id) || 0), eq(schema.workspaces.whitelabelId, session.whitelabel.id)));
  if (!ws) notFound();
  const [ent, used, plans] = await Promise.all([
    getEntitlements(ws),
    usage(ws.id),
    db.select().from(schema.plans).where(eq(schema.plans.whitelabelId, session.whitelabel.id)).orderBy(asc(schema.plans.priceAmount)),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/workspaces" className="text-sm text-muted hover:text-foreground">
        ← Bot Accounts
      </Link>
      <PageHeader
        title={ws.name}
        description={`Account ID ${ws.id}`}
        actions={ent.ok ? <Badge tone="green">Bot running</Badge> : <Badge tone="red">Bot paused</Badge>}
      />
      <Card>
        <h2 className="font-semibold">Subscription</h2>
        <dl className="mt-3 grid grid-cols-[10rem_1fr] gap-y-1.5 text-sm">
          <dt className="text-muted">Plan</dt>
          <dd>
            {ent.plan ? `${ent.plan.name} · ${money(ent.plan.priceAmount, ent.plan.currency)}` : ent.billingEnabled ? "None" : "No plans set up (unlimited)"}
          </dd>
          <dt className="text-muted">Status</dt>
          <dd>
            {STATUS_LABEL[ws.subscriptionStatus]} {ws.billingMode === "manual" ? <Badge>set manually</Badge> : null}
          </dd>
          {ws.trialEndsAt ? (
            <>
              <dt className="text-muted">Trial ends</dt>
              <dd>{formatDate(ws.trialEndsAt, ws.timezone)}</dd>
            </>
          ) : null}
          {ws.currentPeriodEnd ? (
            <>
              <dt className="text-muted">Paid until</dt>
              <dd>{formatDate(ws.currentPeriodEnd, ws.timezone)}</dd>
            </>
          ) : null}
          {ws.providerSubscriptionId ? (
            <>
              <dt className="text-muted">Razorpay subscription</dt>
              <dd className="font-mono text-xs">{ws.providerSubscriptionId}</dd>
            </>
          ) : null}
          {ent.reason ? (
            <>
              <dt className="text-muted">Why paused</dt>
              <dd className="text-red-700">{ent.reason}</dd>
            </>
          ) : null}
        </dl>
        <p className="mt-3 text-sm text-muted">
          Usage: {used.contacts} / {limitLabel(ent.limits.contacts)} contacts · {used.channels} / {limitLabel(ent.limits.channels)} channels ·{" "}
          {used.members} / {limitLabel(ent.limits.members)} team members
        </p>
      </Card>
      <Card>
        <h2 className="font-semibold">Set plan manually</h2>
        <p className="mt-1 text-sm text-muted">
          For clients who pay you offline, free accounts, or extending a trial. A later online payment by the client takes over again.
        </p>
        <div className="mt-4">
          <ManualBillingForm
            workspaceId={ws.id}
            plans={plans.map((p) => ({ id: p.id, label: `${p.name} (${money(p.priceAmount, p.currency)})${p.active ? "" : " – archived"}` }))}
            initial={{
              planId: ws.planId ?? 0,
              status: ws.subscriptionStatus,
              trialEndsAt: day(ws.trialEndsAt),
              currentPeriodEnd: day(ws.currentPeriodEnd),
            }}
          />
        </div>
      </Card>
    </div>
  );
}
