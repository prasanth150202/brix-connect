import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { requestOrigin } from "@/lib/tenant";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { Badge, Card, PageHeader } from "@/components/ui";
import { regenerateApiKey } from "../../actions";
import { deleteWebhook, toggleWebhook } from "./actions";
import { TestButton, WebhookForm } from "./forms";

export const metadata: Metadata = { title: "Developers" };

const ENDPOINTS: [string, string, string][] = [
  ["GET", "/api/v1/me", "Check your key; returns the bot account."],
  ["GET", "/api/v1/contacts?search=&field=&value=&limit=50&after=", "List contacts. field + value keep contacts whose custom field equals the value. Paginate with next_after."],
  ["POST", "/api/v1/contacts", "Create or update a contact. Body: channel, phone or channel_user_id, name, email, fields, tags, flow_id."],
  ["GET", "/api/v1/contacts/:id", "Get a contact with its tags."],
  ["PATCH", "/api/v1/contacts/:id", "Update name, email, subscribed, fields, add_tags, remove_tags."],
  ["POST", "/api/v1/contacts/:id/messages", "Send { text, buttons? }, { image: { url, caption? }, buttons? } (up to 3 buttons) or a WhatsApp { template: { name, language, params } }."],
  ["POST", "/api/v1/contacts/:id/flows/:flowId", "Start a published flow."],
  ["GET", "/api/v1/contacts/:id/tags", "The contact's tags."],
  ["POST", "/api/v1/contacts/:id/tags", "Add a tag by name { name }; it is created if new."],
  ["DELETE", "/api/v1/contacts/:id/tags/:tagId", "Remove a tag from the contact."],
  ["GET", "/api/v1/contacts/:id/fields", "The contact's custom field values as { name: value }."],
  ["GET", "/api/v1/contacts/:id/fields/:name", "One value; 404 if the contact has none."],
  ["PUT", "/api/v1/contacts/:id/fields/:name", "Set a value { value }. The field is defined on first use."],
  ["DELETE", "/api/v1/contacts/:id/fields/:name", "Clear a value."],
  ["GET", "/api/v1/tags", "All tags."],
  ["POST", "/api/v1/tags", "Create a tag { name } (returns the existing one if it already exists)."],
  ["GET", "/api/v1/tags/:id", "Get a tag."],
  ["DELETE", "/api/v1/tags/:id", "Delete a tag and remove it from every contact."],
  ["GET", "/api/v1/custom-fields", "All custom field definitions."],
  ["POST", "/api/v1/custom-fields", "Define a field { name, type?, description? }. Types: text, number, boolean, date, datetime, json."],
  ["GET", "/api/v1/custom-fields/:id", "Get a field definition."],
  ["GET", "/api/v1/flows", "List published flows."],
];

export default async function DevelopersPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const manage = canManage(role);
  const wsId = String(workspace.id);
  const hooks = await db
    .select()
    .from(schema.webhookEndpoints)
    .where(eq(schema.webhookEndpoints.workspaceId, workspace.id))
    .orderBy(desc(schema.webhookEndpoints.createdAt));
  const origin = await requestOrigin();

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Developers" description="Connect this bot account to your own systems with the REST API and webhooks." />

      {manage ? (
        <Card>
          <h2 className="font-semibold">API key</h2>
          <p className="mt-1 text-sm text-muted">
            Send it as <code>Authorization: Bearer &lt;key&gt;</code>. Tools that can&apos;t set headers can add <code>?api_key=</code> to the URL. Keep it secret; regenerate it if it leaks.
          </p>
          <div className="mt-3 flex items-center gap-3">
            <code className="rounded bg-gray-100 px-2 py-1 font-mono text-xs">{workspace.apiKey}</code>
            <form action={regenerateApiKey.bind(null, wsId)}>
              <button className="text-xs text-link hover:underline">Regenerate</button>
            </form>
          </div>
        </Card>
      ) : null}

      <Card>
        <h2 className="font-semibold">Webhooks</h2>
        <p className="mt-1 text-sm text-muted">
          We POST JSON to your URL when events happen, signed with the header <code>X-Brix-Signature: t=&lt;unix&gt;,v1=&lt;hmac&gt;</code>, where the HMAC-SHA256
          of <code>&lt;t&gt;.&lt;raw body&gt;</code> uses your endpoint&apos;s secret. Failed deliveries are retried with backoff.
        </p>
        <ul className="mt-4 divide-y divide-border">
          {hooks.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs">{h.url}</p>
                <p className="text-xs text-muted">
                  {h.events.join(", ")} · last: {h.lastStatus ?? "never"}
                  {h.lastDeliveryAt ? ` (${h.lastDeliveryAt.toLocaleString()})` : ""}
                </p>
              </div>
              {manage ? (
                <span className="flex items-center gap-3">
                  <TestButton wsId={wsId} id={h.id} />
                  <form action={toggleWebhook.bind(null, wsId, h.id, !h.active)}>
                    <button>{h.active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}</button>
                  </form>
                  <form action={deleteWebhook.bind(null, wsId, h.id)}>
                    <button className="text-xs text-red-600 hover:underline">Delete</button>
                  </form>
                </span>
              ) : null}
            </li>
          ))}
          {hooks.length === 0 ? <li className="py-3 text-sm text-muted">No webhooks yet.</li> : null}
        </ul>
        {manage ? <WebhookForm wsId={wsId} events={WEBHOOK_EVENTS} /> : null}
      </Card>

      <Card>
        <h2 className="font-semibold">REST API</h2>
        <p className="mt-1 text-sm text-muted">Base URL {origin}. JSON in and out; 120 requests per minute.</p>
        <table className="mt-3 w-full text-left text-sm">
          <tbody className="divide-y divide-border">
            {ENDPOINTS.map(([m, path, desc]) => (
              <tr key={m + path}>
                <td className="py-2 pr-3 align-top">
                  <Badge tone={m === "GET" ? "gray" : "amber"}>{m}</Badge>
                </td>
                <td className="py-2 pr-3 align-top font-mono text-xs">{path}</td>
                <td className="py-2 align-top text-muted">{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <pre className="mt-4 overflow-x-auto rounded-md bg-gray-900 p-3 text-xs text-gray-100">{`curl -X POST ${origin}/api/v1/contacts \\
  -H "Authorization: Bearer YOUR_API_KEY" -H "Content-Type: application/json" \\
  -d '{"phone":"+919876543210","name":"Asha","tags":["website-lead"],"fields":{"city":"Chennai"}}'`}</pre>
      </Card>
    </div>
  );
}
