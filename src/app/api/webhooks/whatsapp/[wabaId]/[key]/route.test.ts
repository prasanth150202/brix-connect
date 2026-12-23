import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { connectWhatsApp, disconnectChannel } from "@/app/app/[ws]/channels/actions";
import { db, schema } from "@/db";
import { callbackFor } from "@/lib/channels/whatsapp-callback";
import { addMember, dbReady, makeUser, makeWhitelabel, makeWorkspace, resetDb, signIn } from "@/test/factories";
import { GET, POST } from "./route";

const PHONE = "556444000000001";
const WABA = "188738000000001";

const at = (url: string) => {
  const [wabaId, key] = new URL(url).pathname.split("/").slice(-2);
  return { params: Promise.resolve({ wabaId, key }) };
};
const post = (url: string, body: unknown) => POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body) }), at(url));
const hello = (phone = PHONE, waba = WABA, id = "wamid.1") => ({
  object: "whatsapp_business_account",
  entry: [{ id: waba, changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, contacts: [{ wa_id: "919800000001", profile: { name: "Asha" } }], messages: [{ from: "919800000001", id, type: "text", text: { body: "hi" } }] } }] }],
});

describe("private WhatsApp callback", { skip: !dbReady && "test database unavailable" }, () => {
  let calls: { url: string; body: Record<string, string> }[];
  beforeEach(async () => {
    await resetDb();
    process.env.PUBLIC_BASE_URL = "https://brix.example.com";
    calls = [];
    mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
      return new Response(JSON.stringify({ success: true, display_phone_number: "+91 1", verified_name: "Shop" }), { status: 200 });
    });
  });
  afterEach(() => {
    mock.restoreAll();
    delete process.env.PUBLIC_BASE_URL;
  });

  async function owner() {
    const { wl, host } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    const user = await makeUser(wl.id);
    await addMember(ws.id, user.id, "owner");
    await signIn(host, user.id);
    return ws;
  }
  async function connect(ws: { id: number }, phone = PHONE) {
    const form = new FormData();
    form.set("phoneNumberId", phone);
    form.set("wabaId", WABA);
    form.set("accessToken", "token-from-the-customers-own-app");
    return connectWhatsApp(String(ws.id), undefined, form);
  }
  const events = () => db.select().from(schema.inboundEvents);

  test("connecting with only the two ids and a token registers a private URL that then receives messages", async () => {
    const ws = await owner();
    assert.equal((await connect(ws))?.error, undefined);
    const sub = calls.find((c) => c.url.endsWith(`/${WABA}/subscribed_apps`))!;
    const url = sub.body.override_callback_uri;
    assert.ok(url.startsWith(`https://brix.example.com/api/webhooks/whatsapp/${WABA}/`));
    assert.ok(url.length <= 200, "Meta's limit");

    const check = `${url}?hub.mode=subscribe&hub.challenge=4242&hub.verify_token=${sub.body.verify_token}`;
    const verified = await GET(new NextRequest(check), at(url));
    assert.deepEqual([verified.status, await verified.text()], [200, "4242"]);

    assert.equal((await post(url, hello())).status, 200);
    const [row] = await events();
    assert.equal(row.providerEventId, "msg:wamid.1");
    assert.deepEqual(row.payload.kind === "message" && row.payload.input, { kind: "text", text: "hi" });
    await post(url, hello());
    assert.equal((await events()).length, 1, "a repeated delivery is ignored");
  });

  test("a wrong key, or another account's key, is refused", async () => {
    await connect(await owner());
    const good = callbackFor(WABA)!.url;
    const guess = good.slice(0, -1) + (good.endsWith("A") ? "B" : "A");
    const othersKey = callbackFor("999")!.url.replace("/999/", `/${WABA}/`);
    for (const url of [guess, othersKey]) {
      assert.equal((await post(url, hello())).status, 403);
      assert.equal((await GET(new NextRequest(`${url}?hub.mode=subscribe&hub.challenge=1&hub.verify_token=whatsapp`), at(url))).status, 403);
    }
    assert.equal((await events()).length, 0);
  });

  test("an account's own URL can't post messages for a number on a different account", async () => {
    await connect(await owner());
    const theirs = callbackFor("999")!.url;
    await post(theirs, hello(PHONE, WABA)); // names our account in the entry
    await post(theirs, hello(PHONE, "999")); // names theirs, with our number
    assert.equal((await events()).length, 0);
  });

  test("disconnecting releases the callback only with the account's last number", async () => {
    const ws = await owner();
    await connect(ws);
    await connect(ws, "556444000000002");
    const channels = await db.select().from(schema.channels).where(eq(schema.channels.type, "whatsapp"));
    assert.equal(channels.length, 2);
    calls = [];
    await disconnectChannel(String(ws.id), channels[0].id);
    assert.equal(calls.length, 0);
    await disconnectChannel(String(ws.id), channels[1].id);
    assert.deepEqual(calls.map((c) => [c.url.split("/").slice(-2).join("/"), c.body]), [[`${WABA}/subscribed_apps`, {}]]);
  });

  test("without a public https address, the app's common URL is used", async () => {
    process.env.PUBLIC_BASE_URL = "http://localhost:3000";
    await connect(await owner());
    assert.deepEqual(calls.find((c) => c.url.endsWith("/subscribed_apps"))!.body, {});
  });
});
