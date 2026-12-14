import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { db, schema } from "@/db";
import { apiCall } from "@/test/api-client";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { GET, POST } from "./route";
import { GET as GET_ONE } from "./[id]/route";

describe("custom fields API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function two() {
    const { wl } = await makeWhitelabel();
    return [await makeWorkspace(wl.id), await makeWorkspace(wl.id)] as const;
  }

  test("creates a field definition, and returns the same one when it already exists", async () => {
    const [a] = await two();
    const first = await apiCall(POST, a.apiKey, { method: "POST", body: { name: "city", type: "text", description: "Where they live" } });
    assert.equal(first.status, 201);
    const field = (await first.json()).data;
    assert.deepEqual({ name: field.name, type: field.type, description: field.description }, { name: "city", type: "text", description: "Where they live" });
    const again = await apiCall(POST, a.apiKey, { method: "POST", body: { name: "city" } });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).data.id, field.id);
  });

  test("defaults to a text field and rejects unknown types and empty names", async () => {
    const [a] = await two();
    const ok = await apiCall(POST, a.apiKey, { method: "POST", body: { name: "plan" } });
    assert.equal((await ok.json()).data.type, "text");
    assert.equal((await apiCall(POST, a.apiKey, { method: "POST", body: { name: "x", type: "emoji" } })).status, 400);
    assert.equal((await apiCall(POST, a.apiKey, { method: "POST", body: { name: " " } })).status, 400);
  });

  test("lists only this account's fields and never shows another account's by id", async () => {
    const [a, b] = await two();
    const [mine] = await db.insert(schema.customFields).values([{ workspaceId: a.id, name: "city" }, { workspaceId: b.id, name: "secret" }]).returning();
    const list = await (await apiCall(GET, a.apiKey)).json();
    assert.deepEqual(list.data.map((f: { name: string }) => f.name), ["city"]);
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params: { id: String(mine.id) } })).status, 200);
    assert.equal((await apiCall(GET_ONE, b.apiKey, { params: { id: String(mine.id) } })).status, 404);
  });
});
