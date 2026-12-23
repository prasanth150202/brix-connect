import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { signState } from "@/lib/meta-oauth";
import { addMember, dbReady, makeUser, makeWhitelabel, makeWorkspace, resetDb, signIn } from "@/test/factories";
import { GET as callback } from "./callback/route";
import { GET as finish } from "./finish/route";

describe("Connect with Facebook", { skip: !dbReady && "test database unavailable" }, () => {
  const saved = { ...process.env };
  let calls: string[];
  beforeEach(async () => {
    await resetDb();
    Object.assign(process.env, { PUBLIC_BASE_URL: "https://platform.example.com", META_APP_ID: "1", META_APP_SECRET: "s" });
    calls = [];
    mock.method(globalThis, "fetch", async (url: string | URL) => {
      calls.push(String(url));
      const body = String(url).includes("me/accounts")
        ? { data: [{ id: "page1", name: "Shop", access_token: "pt" }] }
        : { access_token: "t", id: "page1", name: "Shop", success: true };
      return new Response(JSON.stringify(body), { status: 200 });
    });
  });
  afterEach(() => {
    mock.restoreAll();
    for (const k of ["PUBLIC_BASE_URL", "META_APP_ID", "META_APP_SECRET"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  async function setup() {
    const { wl, host } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    const [starter, other] = [await makeUser(wl.id), await makeUser(wl.id)];
    await addMember(ws.id, starter.id, "owner");
    await addMember(ws.id, other.id, "owner");
    return { host, ws, starter, other, state: signState({ ws: ws.id, uid: starter.id, ret: `https://${host}` }) };
  }
  const arrive = async (state: string) => {
    const r = await callback(new NextRequest(`https://platform.example.com/api/meta/oauth/callback?${new URLSearchParams({ state, code: "c0de" })}`));
    return r.headers.get("location")!;
  };

  test("Meta's reply is passed to the domain the user is on, and nothing is connected yet", async () => {
    const { host, state } = await setup();
    const next = new URL(await arrive(state));
    assert.equal(next.origin + next.pathname, `https://${host}/api/meta/oauth/finish`);
    assert.equal(next.searchParams.get("code"), "c0de");
    assert.equal(calls.length, 0);
  });

  test("the person who started it gets their Pages connected", async () => {
    const { host, starter, state } = await setup();
    await signIn(host, starter.id);
    const r = await finish(new NextRequest(await arrive(state)));
    assert.match(new URL(r.headers.get("location")!).searchParams.get("meta_ok") ?? "", /Shop/);
    assert.equal((await db.select().from(schema.channels)).length, 1);
  });

  test("a link opened by anyone else connects nothing", async () => {
    const { host, other, state } = await setup();
    const url = await arrive(state);
    await signIn(host, other.id);
    const r = await finish(new NextRequest(url));
    assert.match(new URL(r.headers.get("location")!).searchParams.get("meta_error") ?? "", /someone else/);
    assert.equal(calls.length, 0);
    assert.equal((await db.select().from(schema.channels)).length, 0);
  });

  test("a signed-out browser is sent to log in", async () => {
    const { host, starter, state } = await setup();
    const url = await arrive(state);
    await signIn(host, starter.id, { expiresAt: new Date(0) });
    await assert.rejects(finish(new NextRequest(url)), /NEXT_REDIRECT \/login/);
    assert.equal(calls.length, 0);
  });
});
