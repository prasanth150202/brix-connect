import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { POST } from "./route";

describe("POST /api/v1/contacts and the plan's contact limit", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function workspaceWithLimit(contacts: number | null) {
    const { wl } = await makeWhitelabel();
    const [plan] = await db
      .insert(schema.plans)
      .values({ whitelabelId: wl.id, name: "Tiny", isDefault: true, limits: { contacts, channels: null, members: null }, features: ALL_FEATURES })
      .returning();
    const ws = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
    await db.insert(schema.channels).values({ workspaceId: ws.id, type: "whatsapp", name: "WA", externalId: `wa-${ws.id}` });
    return ws;
  }
  const post = (apiKey: string, phone: string) =>
    POST(
      new NextRequest("http://localhost/api/v1/contacts", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ phone }),
      }),
    );
  const countContacts = async (wsId: number) => (await db.select().from(schema.contacts).where(eq(schema.contacts.workspaceId, wsId))).length;

  test("creates contacts up to the limit", async () => {
    const ws = await workspaceWithLimit(2);
    assert.equal((await post(ws.apiKey, "+919876543210")).status, 201);
    assert.equal((await post(ws.apiKey, "+919876543211")).status, 201);
    assert.equal(await countContacts(ws.id), 2);
  });

  test("refuses a new contact beyond the limit and says why", async () => {
    const ws = await workspaceWithLimit(1);
    assert.equal((await post(ws.apiKey, "+919876543210")).status, 201);
    const res = await post(ws.apiKey, "+919876543211");
    assert.equal(res.status, 403);
    assert.match((await res.json()).error.message, /plan allows 1 contact/);
    assert.equal(await countContacts(ws.id), 1);
  });

  test("still updates an existing contact when the account is at its limit", async () => {
    const ws = await workspaceWithLimit(1);
    await post(ws.apiKey, "+919876543210");
    assert.equal((await post(ws.apiKey, "+919876543210")).status, 200);
  });

  test("a plan with no contact limit is never refused", async () => {
    const ws = await workspaceWithLimit(null);
    for (const p of ["+919876543210", "+919876543211", "+919876543212"]) assert.equal((await post(ws.apiKey, p)).status, 201);
  });
});
