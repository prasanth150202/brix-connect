import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { planUsageCounts } from "@/lib/billing/entitlements";
import { limitLabel, money } from "@/lib/billing/format";
import { Badge, Card, PageHeader } from "@/components/ui";
import { setPlanActive } from "../billing-actions";
import { PlanForm } from "./plan-form";

export const metadata: Metadata = { title: "Plans" };

const lim = limitLabel;

export default async function PlansPage() {
  const { session } = await requireAdmin("billing");
  const plans = await db.select().from(schema.plans).where(eq(schema.plans.whitelabelId, session.whitelabel.id)).orderBy(asc(schema.plans.priceAmount));
  const counts = await planUsageCounts(session.whitelabel.id);

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="Plans"
        description="What your clients can subscribe to. With no plans, every account is unlimited and free. New bot accounts start on the default plan."
      />
      {plans.map((p) => (
        <Card key={p.id} className={p.active ? "" : "opacity-60"}>
          <details>
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
              <span>
                <span className="text-lg font-semibold">{p.name}</span>{" "}
                <span className="text-muted">
                  · {money(p.priceAmount, p.currency)}
                  {p.priceAmount ? `/${p.interval === "monthly" ? "month" : "year"}` : ""}
                  {p.trialDays ? ` · ${p.trialDays}-day trial` : ""}
                </span>
              </span>
              <span className="flex gap-2">
                {p.isDefault ? <Badge tone="green">Default</Badge> : null}
                {!p.isPublic ? <Badge>Hidden</Badge> : null}
                {!p.active ? <Badge tone="red">Archived</Badge> : null}
                <Badge>{counts.find((c) => c.planId === p.id)?.n ?? 0} accounts</Badge>
              </span>
            </summary>
            <p className="mt-2 text-sm text-muted">
              Contacts {lim(p.limits.contacts)} · Channels {lim(p.limits.channels)} · Team {lim(p.limits.members)} ·{" "}
              {Object.entries(p.features)
                .filter(([, on]) => on)
                .map(([k]) => ({ ai: "AI", broadcasts: "Broadcasts", sequences: "Sequences", automations: "Automations" })[k])
                .join(", ") || "No extras"}
            </p>
            <div className="mt-4 border-t border-border pt-4">
              <PlanForm plan={p} />
              <form action={setPlanActive.bind(null, p.id, !p.active)} className="mt-3">
                <button className="text-sm text-muted hover:underline">{p.active ? "Archive plan (existing accounts keep it)" : "Restore plan"}</button>
              </form>
            </div>
          </details>
        </Card>
      ))}
      <Card>
        <h2 className="mb-4 font-semibold">New plan</h2>
        <PlanForm plan={null} />
      </Card>
    </div>
  );
}
