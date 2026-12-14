import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { apiCall } from "@/test/api-client";
import { dbReady, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { GET, POST } from "./route";
import { DELETE, GET as GET_ONE, PATCH } from "./[id]/route";
import { DELETE as DELETE_CATEGORY } from "../product-categories/[id]/route";
import { GET as GET_CATEGORIES, POST as POST_CATEGORY } from "../product-categories/route";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const valid = { name: "Masala tea", description: "100g", image_url: "https://cdn.example.com/t.jpg", price_minor: 25_000, sale_price_minor: 19_950, stock: 10, category_id: null };

describe("products API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function accounts() {
    const { wl } = await makeWhitelabel();
    return { wl, a: await makeWorkspace(wl.id), b: await makeWorkspace(wl.id) };
  }

  test("creates a product and returns it", async () => {
    const { a } = await accounts();
    const res = await apiCall(POST, a.apiKey, { method: "POST", body: valid });
    assert.equal(res.status, 201);
    const p: Json = (await res.json()).data;
    assert.deepEqual(
      [p.name, p.description, p.price_minor, p.sale_price_minor, p.effective_price_minor, p.stock, p.active],
      ["Masala tea", "100g", 25_000, 19_950, 19_950, 10, true],
    );
  });

  test("rejects a bad product with a clear message and writes nothing", async () => {
    const { a } = await accounts();
    for (const body of [{ ...valid, name: " " }, { ...valid, price_minor: -1 }, { ...valid, price_minor: 1.5 }, { ...valid, sale_price_minor: 30_000 }, { ...valid, image_url: "javascript:x" }, { ...valid, price_minor: "12" }, { name: "No price" }]) {
      const res = await apiCall(POST, a.apiKey, { method: "POST", body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await db.select().from(schema.products)).length, 0);
  });

  test("lists only this account's live products, with search, category, active filters and paging", async () => {
    const { a, b } = await accounts();
    const [cat] = await db.insert(schema.productCategories).values({ workspaceId: a.id, name: "Tea" }).returning();
    const chai = await makeProduct(a.id, { name: "Chai", categoryId: cat.id });
    await makeProduct(a.id, { name: "Mug" });
    await makeProduct(a.id, { name: "Hidden chai", active: false, categoryId: cat.id });
    await makeProduct(a.id, { name: "Deleted", deletedAt: new Date() });
    await makeProduct(b.id, { name: "Theirs" });
    const names = async (query: string) => ((await (await apiCall(GET, a.apiKey, { query })).json()).data as Json[]).map((p) => p.name);
    assert.deepEqual(await names(""), ["Chai", "Mug", "Hidden chai"]);
    assert.deepEqual(await names("?q=chai"), ["Chai", "Hidden chai"]);
    assert.deepEqual(await names(`?category_id=${cat.id}&active=true`), ["Chai"]);
    assert.deepEqual(await names("?active=false"), ["Hidden chai"]);
    const page = await (await apiCall(GET, a.apiKey, { query: "?limit=1" })).json();
    assert.equal(page.data[0].id, chai.id);
    assert.equal(page.next_after, chai.id);
    const last = await (await apiCall(GET, a.apiKey, { query: "?limit=5&after=" + chai.id })).json();
    assert.equal(last.next_after, null);
  });

  test("gets, updates (partially) and deletes a product", async () => {
    const { a } = await accounts();
    const p = await makeProduct(a.id, { name: "Tea", priceMinor: 10_000, stock: 5 });
    const params = { id: String(p.id) };
    assert.equal((await (await apiCall(GET_ONE, a.apiKey, { params })).json()).data.name, "Tea");
    const patched = await apiCall(PATCH, a.apiKey, { method: "PATCH", params, body: { price_minor: 12_000, stock: null, active: false } });
    assert.equal(patched.status, 200);
    const row: Json = (await patched.json()).data;
    assert.deepEqual([row.name, row.price_minor, row.stock, row.active], ["Tea", 12_000, null, false]);
    assert.equal((await apiCall(PATCH, a.apiKey, { method: "PATCH", params, body: { sale_price_minor: 99_999 } })).status, 400);
    assert.equal((await apiCall(DELETE, a.apiKey, { method: "DELETE", params })).status, 204);
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params })).status, 404);
  });

  test("another account can't see, change or delete a product", async () => {
    const { a, b } = await accounts();
    const p = await makeProduct(a.id, { name: "Mine" });
    const params = { id: String(p.id) };
    assert.equal((await apiCall(GET_ONE, b.apiKey, { params })).status, 404);
    assert.equal((await apiCall(PATCH, b.apiKey, { method: "PATCH", params, body: { name: "Hacked" } })).status, 404);
    assert.equal((await apiCall(DELETE, b.apiKey, { method: "DELETE", params })).status, 404);
    assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, p.id)))[0].name, "Mine");
  });

  test("non-numeric ids are 404", async () => {
    const { a } = await accounts();
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params: { id: "abc" } })).status, 404);
  });

  test("a plan without the store feature is refused with a code", async () => {
    const { wl } = await makeWhitelabel();
    const [plan] = await db
      .insert(schema.plans)
      .values({ whitelabelId: wl.id, name: "Starter", isDefault: true, limits: { contacts: null, channels: null, members: null }, features: { ...ALL_FEATURES, ecommerce: false } })
      .returning();
    const ws = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
    const res = await apiCall(GET, ws.apiKey);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "not_in_plan");
  });

  test("a bad key is 401", async () => {
    assert.equal((await apiCall(GET, "nope")).status, 401);
  });

  describe("categories", () => {
    test("create is idempotent, list is per account, delete leaves products uncategorised", async () => {
      const { a, b } = await accounts();
      const first = await apiCall(POST_CATEGORY, a.apiKey, { method: "POST", body: { name: " Tea " } });
      assert.equal(first.status, 201);
      const cat: Json = (await first.json()).data;
      assert.equal(cat.name, "Tea");
      const again = await apiCall(POST_CATEGORY, a.apiKey, { method: "POST", body: { name: "Tea" } });
      assert.equal(again.status, 200);
      assert.equal((await again.json()).data.id, cat.id);
      await apiCall(POST_CATEGORY, b.apiKey, { method: "POST", body: { name: "Other" } });
      assert.deepEqual(((await (await apiCall(GET_CATEGORIES, a.apiKey)).json()).data as Json[]).map((c) => c.name), ["Tea"]);
      assert.equal((await apiCall(POST_CATEGORY, a.apiKey, { method: "POST", body: { name: "" } })).status, 400);

      const p = await makeProduct(a.id, { categoryId: cat.id });
      assert.equal((await apiCall(DELETE_CATEGORY, b.apiKey, { method: "DELETE", params: { id: String(cat.id) } })).status, 404);
      assert.equal((await apiCall(DELETE_CATEGORY, a.apiKey, { method: "DELETE", params: { id: String(cat.id) } })).status, 204);
      assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, p.id)))[0].categoryId, null);
    });
  });
});
