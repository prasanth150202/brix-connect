import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { getEntitlements } from "@/lib/billing/entitlements";
import { featureLabel } from "@/lib/billing/plan-features";
import { Card, PageHeader } from "@/components/ui";
import { StoreTabs } from "./store-tabs";

export default async function StoreLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireWorkspace(ws);
  const ent = await getEntitlements(workspace);
  const base = `/app/${workspace.id}`;

  if (!ent.features.ecommerce) {
    return (
      <div>
        <PageHeader title="Store" description="Sell products in chat: customers add to a cart and check out, and you manage the orders here." />
        <Card className="max-w-xl">
          <p className="font-medium">{featureLabel("ecommerce")} aren&apos;t included in your {ent.plan?.name ?? ""} plan.</p>
          <p className="mt-1 text-sm text-muted">Upgrade to start selling in chat.</p>
          {ent.billingEnabled ? (
            <Link href={`${base}/billing`} className="mt-4 inline-block text-sm font-medium text-brand hover:underline">
              Go to Billing
            </Link>
          ) : null}
        </Card>
      </div>
    );
  }
  return (
    <div>
      <StoreTabs base={`${base}/store`} />
      {children}
    </div>
  );
}
