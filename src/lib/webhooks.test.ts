import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { encrypt } from "./crypto";
import { PermanentJobError } from "./jobs";
import { deliverWebhook } from "./webhooks";

describe("webhook delivery", { skip: !dbReady && "test database unavailable" }, () => {
  let server: Server;
  let port: number;
  let status = 200;
  let received: { headers: IncomingMessage["headers"]; body: string }[] = [];

  before(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        received.push({ headers: req.headers, body });
        res.statusCode = status;
        res.end("{}");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  after(() => void server.close());
  beforeEach(async () => {
    await resetDb();
    received = [];
    status = 200;
  });

  async function endpoint() {
    const { wl } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    const [ep] = await db
      .insert(schema.webhookEndpoints)
      .values({ workspaceId: ws.id, url: `http://127.0.0.1:${port}/hook`, secret: encrypt("shh"), events: ["contact.created"] })
      .returning();
    return ep;
  }
  const deliver = (endpointId: number) => deliverWebhook({ endpointId, body: { id: "evt_1", event: "contact.created", data: { a: 1 } } });

  test("posts the JSON body with a signature the receiver can verify", async () => {
    const ep = await endpoint();
    await deliver(ep.id);
    assert.equal(received.length, 1);
    const { headers, body } = received[0];
    const [t, v1] = String(headers["x-brix-signature"]).split(",").map((p) => p.split("=")[1]);
    assert.equal(v1, createHmac("sha256", "shh").update(`${t}.${body}`).digest("hex"));
    assert.equal(headers["x-brix-event"], "contact.created");
    assert.equal(JSON.parse(body).data.a, 1);
  });

  test("a 500 is retryable (plain error)", async () => {
    const ep = await endpoint();
    status = 500;
    await assert.rejects(deliver(ep.id), (e: Error) => /answered 500/.test(e.message) && !(e instanceof PermanentJobError));
  });

  test("a 429 and a 408 are retryable", async () => {
    const ep = await endpoint();
    for (const s of [429, 408]) {
      status = s;
      await assert.rejects(deliver(ep.id), (e: Error) => !(e instanceof PermanentJobError));
    }
  });

  test("a 404 or 410 is permanent: retrying will not help", async () => {
    const ep = await endpoint();
    for (const s of [404, 410, 400]) {
      status = s;
      await assert.rejects(deliver(ep.id), PermanentJobError);
    }
  });

  test("records the last status on the endpoint", async () => {
    const ep = await endpoint();
    status = 503;
    await assert.rejects(deliver(ep.id));
    const [row] = await db.select().from(schema.webhookEndpoints);
    assert.match(row.lastStatus ?? "", /503/);
  });
});
