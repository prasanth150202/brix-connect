import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { requestHost } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";
import { deleteEntryPoint } from "./actions";
import { CopyButton, EntryPointForm } from "./forms";

export const metadata: Metadata = { title: "Entry points & QR codes" };

export default async function EntryPointsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const manage = canManage(role);
  const [rows, channels, flows] = await Promise.all([
    db
      .select({ ep: schema.entryPoints, channelType: schema.channels.type, channelName: schema.channels.name, flowName: schema.flows.name })
      .from(schema.entryPoints)
      .innerJoin(schema.channels, eq(schema.entryPoints.channelId, schema.channels.id))
      .leftJoin(schema.flows, eq(schema.entryPoints.flowId, schema.flows.id))
      .where(eq(schema.entryPoints.workspaceId, workspace.id))
      .orderBy(desc(schema.entryPoints.createdAt)),
    db
      .select({ id: schema.channels.id, name: schema.channels.name, type: schema.channels.type })
      .from(schema.channels)
      .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.active, true))),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)))
      .orderBy(asc(schema.flows.name)),
  ]);
  const host = await requestHost();
  const origin = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}${process.env.NODE_ENV === "production" ? "" : ":" + (process.env.PORT ?? "3000")}`;

  return (
    <div className="max-w-4xl space-y-6">
      <Link href={`/app/${wsId}/tools`} className="text-sm text-muted hover:text-foreground">
        ← Tools
      </Link>
      <PageHeader
        title="Entry points & QR codes"
        description="Links and QR codes that open a chat with your bot, tag the contact and start a flow. Put them on your website, ads, packaging or shop counter."
      />
      {rows.length === 0 ? <p className="text-sm text-muted">No links yet.</p> : null}
      {rows.map(({ ep, channelType, channelName, flowName }) => {
        const short = `${origin}/r/${ep.code}`;
        return (
          <Card key={ep.id} className="flex flex-wrap gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG */}
            <img src={`/api/qr/${ep.code}`} alt={`QR code for ${ep.name}`} className="size-28 rounded border border-border" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="font-semibold">
                {ep.name} <Badge>{channelType}</Badge>
              </p>
              <p className="text-sm text-muted">
                {channelName} · starts {flowName ?? "no flow"}
                {ep.tag ? ` · tags “${ep.tag}”` : ""}
              </p>
              <p className="flex items-center gap-2 text-sm">
                <code className="truncate rounded bg-gray-100 px-2 py-1 text-xs">{short}</code>
                <CopyButton text={short} />
              </p>
              <p className="text-sm">
                <strong>{ep.clicks}</strong> clicks · <strong>{ep.conversions}</strong> chats started
              </p>
              <div className="flex gap-4 text-sm">
                <a href={`/api/qr/${ep.code}?download=1`} className="text-link hover:underline">
                  Download QR (SVG)
                </a>
                {manage ? (
                  <form action={deleteEntryPoint.bind(null, wsId, ep.id)}>
                    <button className="text-red-600 hover:underline">Delete</button>
                  </form>
                ) : null}
              </div>
            </div>
          </Card>
        );
      })}
      {manage ? (
        <Card>
          <h2 className="mb-4 font-semibold">New link</h2>
          {channels.length ? <EntryPointForm wsId={wsId} channels={channels} flows={flows} /> : <p className="text-sm text-muted">Connect a channel first.</p>}
        </Card>
      ) : null}
    </div>
  );
}
