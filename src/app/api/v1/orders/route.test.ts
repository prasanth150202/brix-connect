import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addToCart, checkout } from "@/lib/commerce";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { GET } from "./route";
import { GET as GET_ONE, PATCH } from "./[id]/route";
import { POST as PAY } from "./[id]/pay/route";
import { POST as CANCEL } from "./[id]/cancel/route";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("orders API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function placed(count = 1) {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id, { shippingFlatMinor: 4_900 });
    const b = await makeWorkspace(wl.id);
    const contact = await makeContact(a.id);
    const tea = await makeProduct(a.id, { priceMinor: 10_000, stock: 10 });
    const orders = [];
    for (let i = 0; i < count; i++) {
      await addToCart(contact, tea.id, 2);
      orders.push(await checkout(contact));
    }
    return { a, b, contact, tea, orders, order: orders[0], params: { id: String(orders[0].id) } };
  }
  const stock = async (id: number) => (await db.select().from(schema.products).where(eq(schema.products.id, id)))[0].stock;

  test("lists this account's orders with filters and paging", async () => {
    const { a, b, contact, orders } = await placed(3);
    const theirs = await makeContact(b.id);
    await addToCart(theirs, (await makeProduct(b.id)).id);
    await checkout(theirs);
    await apiCall(PAY, a.apiKey, { method: "POST", params: { id: String(orders[1].id) } });
    await apiCall(PATCH, a.apiKey, { method: "PATCH", params: { id: String(orders[2].id) }, body: { status: "shipped" } });
    const ids = async (query = "") => ((await (await apiCall(GET, a.apiKey, { query })).json()).data as Json[]).map((o) => o.id);
    const [o1, o2, o3] = orders.map((o) => o.id);
    assert.deepEqual(await ids(), [o1, o2, o3]);
    assert.deepEqual(await ids("?paid=true"), [o2]);
    assert.deepEqual(await ids("?paid=false"), [o1, o3]);
    assert.deepEqual(await ids("?status=shipped"), [o3]);
    assert.deepEqual(await ids(`?contact_id=${contact.id}`), [o1, o2, o3]);
    assert.equal((await apiCall(GET, a.apiKey, { query: "?status=bogus" })).status, 400);
    const page = await (await apiCall(GET, a.apiKey, { query: "?limit=2" })).json();
    assert.deepEqual([page.data.length, page.next_after], [2, o2]);
  });

  test("gets one order with its lines", async () => {
    const { a, order, params } = await placed();
    const res = await apiCall(GET_ONE, a.apiKey, { params });
    assert.equal(res.status, 200);
    const o: Json = (await res.json()).data;
    assert.deepEqual([o.id, o.number, o.total_minor, o.items.length], [order.id, 1, 24_900, 1]);
  });

  test("marks an order paid, once", async () => {
    const { a, params } = await placed();
    const first: Json = (await (await apiCall(PAY, a.apiKey, { method: "POST", params })).json()).data;
    assert.equal(first.paid, true);
    const second: Json = (await (await apiCall(PAY, a.apiKey, { method: "POST", params })).json()).data;
    assert.equal(second.paid_at, first.paid_at);
  });

  test("moves the status forward and refuses to go back, with a code", async () => {
    const { a, params } = await placed();
    const patch = (body: unknown) => apiCall(PATCH, a.apiKey, { method: "PATCH", params, body });
    assert.equal((await (await patch({ status: "shipped" })).json()).data.status, "shipped");
    const back = await patch({ status: "processing" });
    assert.equal(back.status, 409);
    assert.equal((await back.json()).error.code, "invalid_transition");
    assert.equal((await patch({ status: "teleported" })).status, 400);
    assert.equal((await patch({})).status, 400);
  });

  test("sets a discount, rejecting amounts bigger than the items", async () => {
    const { a, params } = await placed();
    const ok = await apiCall(PATCH, a.apiKey, { method: "PATCH", params, body: { discount_minor: 5_000 } });
    const o: Json = (await ok.json()).data;
    assert.deepEqual([o.discount_minor, o.total_minor], [5_000, 19_900]);
    const bad = await apiCall(PATCH, a.apiKey, { method: "PATCH", params, body: { discount_minor: 20_001 } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, "invalid_amount");
  });

  test("cancelling puts stock back; cancelling again changes nothing", async () => {
    const { a, tea, params } = await placed();
    assert.equal(await stock(tea.id), 8);
    const res = await apiCall(CANCEL, a.apiKey, { method: "POST", params });
    assert.equal((await res.json()).data.status, "cancelled");
    await apiCall(CANCEL, a.apiKey, { method: "POST", params });
    assert.equal(await stock(tea.id), 10);
  });

  test("another account gets 404 and changes nothing", async () => {
    const { b, tea, params } = await placed();
    const res = await Promise.all([
      apiCall(GET_ONE, b.apiKey, { params }),
      apiCall(PAY, b.apiKey, { method: "POST", params }),
      apiCall(CANCEL, b.apiKey, { method: "POST", params }),
      apiCall(PATCH, b.apiKey, { method: "PATCH", params, body: { status: "shipped" } }),
    ]);
    assert.deepEqual(res.map((r) => r.status), [404, 404, 404, 404]);
    assert.deepEqual(((await (await apiCall(GET, b.apiKey)).json()).data as Json[]).length, 0);
    assert.equal(await stock(tea.id), 8);
    assert.equal((await db.select().from(schema.orders))[0].status, "pending");
  });

  test("a non-numeric id is 404", async () => {
    const { a } = await placed();
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params: { id: "abc" } })).status, 404);
  });
});
