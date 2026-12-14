import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { GET } from "./route";

describe("GET /api/v1/contacts filtered by custom field", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  const list = (key: string, query: string) =>
    GET(new NextRequest(`http://localhost/api/v1/contacts${query}`, { headers: { authorization: `Bearer ${key}` } }));

  test("returns only contacts whose field equals the value, within this account", async () => {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id);
    const b = await makeWorkspace(wl.id);
    const pune = await makeContact(a.id, { fields: { city: "Pune" } });
    await makeContact(a.id, { fields: { city: "Delhi" } });
    await makeContact(a.id, {});
    await makeContact(b.id, { fields: { city: "Pune" } });
    const res = await list(a.apiKey, "?field=city&value=Pune");
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data.map((c: { id: number }) => c.id), [pune.id]);
  });

  test("treats the value literally, not as a pattern or SQL", async () => {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id);
    await makeContact(a.id, { fields: { note: "100%" } });
    await makeContact(a.id, { fields: { note: "1000" } });
    const res = await list(a.apiKey, `?field=note&value=${encodeURIComponent("100%")}`);
    assert.equal((await res.json()).data.length, 1);
    assert.equal((await list(a.apiKey, `?field=${encodeURIComponent("x' or 1=1 --")}&value=1`)).status, 200);
  });

  test("needs field and value together", async () => {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id);
    assert.equal((await list(a.apiKey, "?field=city")).status, 400);
    assert.equal((await list(a.apiKey, "?value=Pune")).status, 400);
  });
});
