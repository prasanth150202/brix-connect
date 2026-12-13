import type { Metadata } from "next";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { StoreSettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Store settings" };

export default async function StoreSettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Store settings" description="Applies to new orders. Orders already placed keep the currency and shipping they were placed with." />
      <Card>
        <StoreSettingsForm wsId={String(workspace.id)} currency={workspace.currency} shipping={(workspace.shippingFlatMinor / 100).toFixed(2)} disabled={!canManage(role)} />
      </Card>
    </div>
  );
}
