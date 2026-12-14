import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth";
import { workspaceAnalytics } from "@/lib/analytics";
import { Card, PageHeader, Stat } from "@/components/ui";
import { ChannelBars, MessagesChart } from "./charts";

export const metadata: Metadata = { title: "Analytics" };

export default async function DashboardPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireWorkspace(ws);
  const { kpi, daily, byChannel } = await workspaceAnalytics(workspace.id, workspace.timezone);

  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" description={`Times shown in ${workspace.timezone}.`} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Contacts" value={kpi.contacts} sub={`${kpi.new_contacts} new in the last 7 days`} />
        <Stat label="Open conversations" value={kpi.open_conversations} sub={`${kpi.needs_human} need a human`} />
        <Stat label="Messages received" value={kpi.received_7d} sub="Last 7 days" />
        <Stat label="Messages sent" value={kpi.sent_7d} sub="Last 7 days, bot and agents" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 p-4 sm:p-6 lg:col-span-2">
          <h2 className="mb-3 font-semibold">Messages per day</h2>
          <MessagesChart data={daily} />
        </Card>
        <Card className="min-w-0 p-4 sm:p-6">
          <h2 className="mb-4 font-semibold">Contacts by channel</h2>
          <ChannelBars data={byChannel} />
        </Card>
      </div>
    </div>
  );
}
