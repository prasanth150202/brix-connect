import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { db, schema } from "@/db";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { addTag, tagNames } from "@/lib/contacts";
import { GET, POST } from "./route";
import { DELETE } from "./[tagId]/route";

describe("contact tags API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function setup() {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id);
    const b = await makeWorkspace(wl.id);
    return { a, b, contact: await makeContact(a.id) };
  }

  test("lists the contact's tags", async () => {
    const { a, contact } = await setup();
    await addTag(contact, "vip");
    await addTag(contact, "lead");
    const res = await apiCall(GET, a.apiKey, { params: { id: String(contact.id) } });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data.map((t: { name: string }) => t.name).sort(), ["lead", "vip"]);
  });

  test("adding a tag by name creates it if needed and is idempotent", async () => {
    const { a, contact } = await setup();
    const add = () => apiCall(POST, a.apiKey, { method: "POST", params: { id: String(contact.id) }, body: { name: "vip" } });
    assert.equal((await add()).status, 200);
    assert.equal((await add()).status, 200);
    assert.deepEqual(await tagNames(contact.id), ["vip"]);
    assert.equal((await db.select().from(schema.tags)).length, 1);
  });

  test("removes a tag from the contact but keeps the tag itself", async () => {
    const { a, contact } = await setup();
    await addTag(contact, "vip");
    const [tag] = await db.select().from(schema.tags);
    const res = await apiCall(DELETE, a.apiKey, { method: "DELETE", params: { id: String(contact.id), tagId: String(tag.id) } });
    assert.equal(res.status, 204);
    assert.deepEqual(await tagNames(contact.id), []);
    assert.equal((await db.select().from(schema.tags)).length, 1);
    // Removing it again is not an error.
    assert.equal((await apiCall(DELETE, a.apiKey, { method: "DELETE", params: { id: String(contact.id), tagId: String(tag.id) } })).status, 204);
  });

  test("another account can neither read nor change this contact's tags", async () => {
    const { b, contact } = await setup();
    const params = { id: String(contact.id) };
    assert.equal((await apiCall(GET, b.apiKey, { params })).status, 404);
    assert.equal((await apiCall(POST, b.apiKey, { method: "POST", params, body: { name: "x" } })).status, 404);
    assert.equal((await apiCall(DELETE, b.apiKey, { method: "DELETE", params: { ...params, tagId: "1" } })).status, 404);
  });

  test("rejects a missing tag name", async () => {
    const { a, contact } = await setup();
    assert.equal((await apiCall(POST, a.apiKey, { method: "POST", params: { id: String(contact.id) }, body: {} })).status, 400);
  });
});
