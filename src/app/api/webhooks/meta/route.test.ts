import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { POST } from "./route";

process.env.META_APP_SECRET = "route-test-secret";

const signed = (body: unknown, secret = "route-test-secret") => {
  const raw = JSON.stringify(body);
  return new NextRequest("http://localhost/api/webhooks/meta", {
    method: "POST",
    body: raw,
    headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` },
  });
};

describe("Meta webhook: template status", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function setup() {
    const { wl } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    const [ch] = await db.insert(schema.channels).values({ workspaceId: ws.id, type: "whatsapp", name: "WA", externalId: "ph1", config: { wabaId: "WABA9" } }).returning();
    const [t] = await db.insert(schema.whatsappTemplates).values({ channelId: ch.id, name: "promo", language: "en_US", status: "PENDING", body: "x" }).returning();
    return t;
  }
  const event = (value: Record<string, unknown>) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "WABA9", time: 1_900_000_000, changes: [{ field: "message_template_status_update", value }] }],
  });

  test("a signed rejection updates the template and is acknowledged", async () => {
    const t = await setup();
    const res = await POST(signed(event({ event: "REJECTED", message_template_name: "promo", message_template_language: "en_US", reason: "PROMOTIONAL" })));
    assert.equal(res.status, 200);
    const [row] = await db.select().from(schema.whatsappTemplates).where(eq(schema.whatsappTemplates.id, t.id));
    assert.deepEqual([row.status, row.reason], ["REJECTED", "Meta says the content is promotional"]);
  });

  test("an unsigned or wrongly signed request changes nothing", async () => {
    const t = await setup();
    const body = event({ event: "APPROVED", message_template_name: "promo", message_template_language: "en_US" });
    assert.equal((await POST(signed(body, "wrong-secret"))).status, 401);
    const unsigned = new NextRequest("http://localhost/api/webhooks/meta", { method: "POST", body: JSON.stringify(body) });
    assert.equal((await POST(unsigned)).status, 401);
    const [row] = await db.select().from(schema.whatsappTemplates).where(eq(schema.whatsappTemplates.id, t.id));
    assert.equal(row.status, "PENDING");
  });
});
