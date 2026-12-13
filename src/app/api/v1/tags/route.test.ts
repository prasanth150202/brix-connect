import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { addTag } from "@/lib/contacts";
import { GET, POST } from "./route";
import { DELETE, GET as GET_ONE } from "./[id]/route";

describe("tags API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function twoWorkspaces() {
    const { wl } = await makeWhitelabel();
    return [await makeWorkspace(wl.id), await makeWorkspace(wl.id)] as const;
  }

  test("lists only this account's tags, alphabetically", async () => {
    const [a, b] = await twoWorkspaces();
    await db.insert(schema.tags).values([
      { workspaceId: a.id, name: "vip" },
      { workspaceId: a.id, name: "lead" },
      { workspaceId: b.id, name: "other-account" },
    ]);
    const res = await apiCall(GET, a.apiKey);
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data.map((t: { name: string }) => t.name), ["lead", "vip"]);
  });

  test("creating a tag returns 201, creating it again returns the same tag with 200", async () => {
    const [a] = await twoWorkspaces();
    const first = await apiCall(POST, a.apiKey, { method: "POST", body: { name: "  vip  " } });
    assert.equal(first.status, 201);
    const created = (await first.json()).data;
    assert.equal(created.name, "vip");
    const again = await apiCall(POST, a.apiKey, { method: "POST", body: { name: "vip" } });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).data.id, created.id);
  });

  test("rejects an empty tag name", async () => {
    const [a] = await twoWorkspaces();
    assert.equal((await apiCall(POST, a.apiKey, { method: "POST", body: { name: "   " } })).status, 400);
  });

  test("fetches a tag by id, but never another account's tag", async () => {
    const [a, b] = await twoWorkspaces();
    const [mine] = await db.insert(schema.tags).values({ workspaceId: a.id, name: "vip" }).returning();
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params: { id: String(mine.id) } })).status, 200);
    assert.equal((await apiCall(GET_ONE, b.apiKey, { params: { id: String(mine.id) } })).status, 404);
  });

  test("deleting a tag also removes it from contacts", async () => {
    const [a, b] = await twoWorkspaces();
    const contact = await makeContact(a.id);
    await addTag(contact, "vip");
    const [tag] = await db.select().from(schema.tags).where(eq(schema.tags.workspaceId, a.id));

    assert.equal((await apiCall(DELETE, b.apiKey, { method: "DELETE", params: { id: String(tag.id) } })).status, 404);
    assert.equal((await apiCall(DELETE, a.apiKey, { method: "DELETE", params: { id: String(tag.id) } })).status, 204);
    assert.equal((await db.select().from(schema.tags)).length, 0);
    assert.equal((await db.select().from(schema.contactTags)).length, 0);
  });
});
