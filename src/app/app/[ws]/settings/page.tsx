import type { Metadata } from "next";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { requestHost } from "@/lib/tenant";
import { Button, ButtonLink, Card, Input, PageHeader } from "@/components/ui";
import { deleteWorkspace, regenerateApiKey, updateWebchatGreeting } from "../../actions";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const manage = canManage(role);
  const wsId = String(workspace.id);
  const [channels, flows] = await Promise.all([
    db.select().from(schema.channels).where(eq(schema.channels.workspaceId, workspace.id)),
    db
      .select({ id: schema.flows.id, name: schema.flows.name, live: schema.flows.publishedVersion })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt)))
      .orderBy(asc(schema.flows.name)),
  ]);
  const webchat = channels.find((c) => c.type === "webchat");
  const host = await requestHost();
  const origin = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}${process.env.NODE_ENV === "production" ? "" : ":" + (process.env.PORT ?? "3000")}`;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Settings" />

      <Card>
        <h2 className="mb-4 font-semibold">General</h2>
        <SettingsForm
          wsId={wsId}
          disabled={!manage}
          flows={flows.map((f) => ({ id: f.id, name: f.live ? f.name : `${f.name} (not published)` }))}
          initial={{
            name: workspace.name,
            timezone: workspace.timezone,
            country: workspace.country ?? "",
            brandColor: workspace.brandColor ?? "",
            devMode: workspace.devMode,
            welcomeFlowId: workspace.welcomeFlowId,
            fallbackFlowId: workspace.fallbackFlowId,
          }}
        />
      </Card>

      {webchat ? (
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Website chat</h2>
            <ButtonLink href={`/webchat/${webchat.externalId}`} target="_blank" variant="secondary">
              Open preview
            </ButtonLink>
          </div>
          <p className="mb-2 text-sm text-muted">Paste this before the closing &lt;/body&gt; tag of your website:</p>
          <pre className="overflow-x-auto rounded-md bg-gray-900 p-3 text-xs text-gray-100">
            {`<script src="${origin}/webchat.js" data-key="${webchat.externalId}" async></script>`}
          </pre>
          {manage ? (
            <form action={updateWebchatGreeting.bind(null, wsId, webchat.id)} className="mt-4 flex items-end gap-2">
              <label className="flex-1 space-y-1.5">
                <span className="text-sm font-medium">Greeting shown when the chat opens</span>
                <Input name="greeting" defaultValue={String(webchat.config.greeting ?? "")} maxLength={500} />
              </label>
              <Button variant="secondary">Save</Button>
            </form>
          ) : null}
        </Card>
      ) : null}

      <Card className="flex items-center justify-between">
        <div>
          <h2 className="font-semibold">Channels</h2>
          <p className="mt-1 text-sm text-muted">
            {channels.filter((c) => c.active).map((c) => c.type).join(", ") || "None"} connected.
          </p>
        </div>
        <ButtonLink href={`/app/${wsId}/channels`} variant="secondary">
          Manage channels
        </ButtonLink>
      </Card>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">API</h2>
          <ButtonLink href={`/app/${wsId}/developers`} variant="secondary">
            Webhooks &amp; API docs
          </ButtonLink>
        </div>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Account ID</dt>
          <dd className="font-mono">{workspace.id}</dd>
          {manage ? (
            <>
              <dt className="text-muted">API key</dt>
              <dd className="flex items-center gap-3">
                <code className="rounded bg-gray-100 px-2 py-1 font-mono text-xs">{workspace.apiKey}</code>
                <form action={regenerateApiKey.bind(null, wsId)}>
                  <button className="text-xs text-link hover:underline">Regenerate</button>
                </form>
              </dd>
            </>
          ) : null}
        </dl>
      </Card>

      {role === "owner" ? (
        <Card className="border-red-200">
          <h2 className="font-semibold text-red-700">Delete account</h2>
          <p className="mt-1 text-sm text-muted">Removes this bot account for everyone. This can&apos;t be undone from the app.</p>
          <form action={deleteWorkspace.bind(null, wsId)} className="mt-4">
            <Button variant="danger">Delete account</Button>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
