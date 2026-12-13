import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { db, schema } from "@/db";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { POST } from "./route";

describe("POST /api/v1/contacts/:id/messages", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function setup() {
    const { wl } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    const contact = await makeContact(ws.id);
    return { ws, params: { id: String(contact.id) } };
  }
  const send = (key: string, params: { id: string }, body: unknown) => apiCall(POST, key, { method: "POST", params, body });
  const stored = async () => (await db.select().from(schema.messages))[0]?.content;

  test("sends an image with a caption", async () => {
    const { ws, params } = await setup();
    await send(ws.apiKey, params, { image: { url: "https://cdn.example.com/a.png", caption: "Our menu" } });
    assert.deepEqual(await stored(), { type: "image", url: "https://cdn.example.com/a.png", caption: "Our menu", raw: { source: "api" } });
  });

  test("sends text with reply buttons", async () => {
    const { ws, params } = await setup();
    await send(ws.apiKey, params, { text: "Pick one", buttons: [{ id: "yes", title: "Yes" }, { id: "no", title: "No" }] });
    assert.deepEqual(await stored(), {
      type: "text",
      text: "Pick one",
      buttons: [{ id: "yes", title: "Yes" }, { id: "no", title: "No" }],
      raw: { source: "api" },
    });
  });

  test("sends an image with buttons", async () => {
    const { ws, params } = await setup();
    await send(ws.apiKey, params, { image: { url: "https://cdn.example.com/a.png", caption: "Choose" }, buttons: [{ id: "a", title: "A" }] });
    const c = (await stored()) as { type: string; buttons: unknown[] };
    assert.equal(c.type, "image");
    assert.equal(c.buttons.length, 1);
  });

  test("rejects non-http image URLs, too many buttons and unusable button ids", async () => {
    const { ws, params } = await setup();
    const bad = [
      { image: { url: "javascript:alert(1)" } },
      { image: { url: "file:///etc/passwd" } },
      { text: "x", buttons: [1, 2, 3, 4].map((n) => ({ id: `b${n}`, title: `B${n}` })) },
      { text: "x", buttons: [{ id: "", title: "A" }] },
      { buttons: [{ id: "a", title: "A" }] },
    ];
    for (const body of bad) assert.equal((await send(ws.apiKey, params, body)).status, 400, JSON.stringify(body));
    assert.equal((await db.select().from(schema.messages)).length, 0);
  });
});
