import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addToCart, checkout, getCart } from "@/lib/commerce";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { DELETE as CLEAR, GET } from "./route";
import { POST as ADD } from "./items/route";
import { DELETE as REMOVE, PUT as SET } from "./items/[productId]/route";
import { POST as CHECKOUT } from "../checkout/route";
import { GET as CONTACT_ORDERS } from "../orders/route";
import { POST as SEND_PRODUCTS } from "../products/route";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("cart, checkout and product messages API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function shop() {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id, { shippingFlatMinor: 4_900 });
    const b = await makeWorkspace(wl.id);
    const contact = await makeContact(a.id);
    const tea = await makeProduct(a.id, { name: "Tea", priceMinor: 10_000, stock: 5 });
    return { wl, a, b, contact, tea, params: { id: String(contact.id) } };
  }

  test("an empty cart, then add, change and remove items", async () => {
    const { a, tea, params } = await shop();
    const empty: Json = (await (await apiCall(GET, a.apiKey, { params })).json()).data;
    assert.deepEqual([empty.items, empty.total_minor, empty.currency], [[], 0, "INR"]);

    const added = await apiCall(ADD, a.apiKey, { method: "POST", params, body: { product_id: tea.id, quantity: 2 } });
    assert.equal(added.status, 200);
    const cart: Json = (await added.json()).data;
    assert.deepEqual(cart.items, [{ product_id: tea.id, name: "Tea", unit_price_minor: 10_000, quantity: 2, line_total_minor: 20_000 }]);
    assert.deepEqual([cart.subtotal_minor, cart.shipping_minor, cart.total_minor], [20_000, 4_900, 24_900]);

    const itemParams = { ...params, productId: String(tea.id) };
    const set = await apiCall(SET, a.apiKey, { method: "PUT", params: itemParams, body: { quantity: 4 } });
    assert.equal((await set.json()).data.items[0].quantity, 4);
    const removed = await apiCall(REMOVE, a.apiKey, { method: "DELETE", params: itemParams });
    assert.equal((await removed.json()).data.items.length, 0);
  });

  test("clearing the cart returns it empty", async () => {
    const { a, contact, tea, params } = await shop();
    await addToCart(contact, tea.id);
    const res = await apiCall(CLEAR, a.apiKey, { method: "DELETE", params });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.items.length, 0);
  });

  test("tells clients what went wrong with a status and a code", async () => {
    const { wl, a, contact, tea, params } = await shop();
    const add = (body: unknown) => apiCall(ADD, a.apiKey, { method: "POST", params, body });
    const cases: [unknown, number, string][] = [
      [{ product_id: tea.id, quantity: 6 }, 409, "insufficient_stock"],
      [{ product_id: tea.id, quantity: 0 }, 400, "invalid_quantity"],
      [{ product_id: 999_999 }, 404, "not_found"],
      [{ product_id: (await makeProduct((await makeWorkspace(wl.id)).id)).id }, 404, "not_found"],
    ];
    for (const [body, status, code] of cases) {
      const res = await add(body);
      assert.equal(res.status, status, JSON.stringify(body));
      assert.equal((await res.json()).error.code, code);
    }
    assert.equal((await add({ nonsense: true })).status, 400);
    assert.equal((await getCart(contact)).items.length, 0);
  });

  test("checkout creates the order (201), and a second try says the cart is empty (409)", async () => {
    const { a, contact, tea, params } = await shop();
    await addToCart(contact, tea.id, 2);
    const res = await apiCall(CHECKOUT, a.apiKey, { method: "POST", params, body: { note: "Deliver to the gate" } });
    assert.equal(res.status, 201);
    const order: Json = (await res.json()).data;
    assert.deepEqual([order.number, order.status, order.paid, order.total_minor, order.note, order.contact_id], [1, "pending", false, 24_900, "Deliver to the gate", contact.id]);
    assert.equal(order.items[0].quantity, 2);
    const again = await apiCall(CHECKOUT, a.apiKey, { method: "POST", params });
    assert.equal(again.status, 409);
    assert.equal((await again.json()).error.code, "empty_cart");
  });

  test("lists a contact's orders, oldest first, and nobody else's", async () => {
    const { a, contact, tea, params } = await shop();
    const other = await makeContact(a.id);
    await addToCart(contact, tea.id);
    const first = await checkout(contact);
    await addToCart(contact, tea.id);
    const second = await checkout(contact);
    await addToCart(other, tea.id);
    await checkout(other);
    const res = await apiCall(CONTACT_ORDERS, a.apiKey, { params });
    assert.deepEqual(((await res.json()).data as Json[]).map((o) => o.id), [first.id, second.id]);
  });

  test("another account's contact is 404 on every endpoint", async () => {
    const { b, tea, params } = await shop();
    const itemParams = { ...params, productId: String(tea.id) };
    const results = await Promise.all([
      apiCall(GET, b.apiKey, { params }),
      apiCall(CLEAR, b.apiKey, { method: "DELETE", params }),
      apiCall(ADD, b.apiKey, { method: "POST", params, body: { product_id: tea.id } }),
      apiCall(SET, b.apiKey, { method: "PUT", params: itemParams, body: { quantity: 1 } }),
      apiCall(REMOVE, b.apiKey, { method: "DELETE", params: itemParams }),
      apiCall(CHECKOUT, b.apiKey, { method: "POST", params }),
      apiCall(CONTACT_ORDERS, b.apiKey, { params }),
      apiCall(SEND_PRODUCTS, b.apiKey, { method: "POST", params, body: { product_ids: [tea.id] } }),
    ]);
    assert.deepEqual(results.map((r) => r.status), Array(8).fill(404));
    assert.equal((await db.select().from(schema.carts)).length, 0);
  });

  describe("sending product cards", () => {
    const sent = async () => (await db.select().from(schema.messages).where(eq(schema.messages.direction, "out"))).map((m) => m.content);

    test("sends a card for each requested product that is on sale", async () => {
      const { a, tea, params } = await shop();
      const mug = await makeProduct(a.id, { name: "Mug", priceMinor: 40_000 });
      const hidden = await makeProduct(a.id, { name: "Hidden", active: false });
      const res = await apiCall(SEND_PRODUCTS, a.apiKey, { method: "POST", params, body: { product_ids: [tea.id, mug.id, hidden.id], text: "Our picks:" } });
      assert.equal(res.status, 200);
      assert.deepEqual((await res.json()).data, { sent: 2, skipped_ids: [hidden.id] });
      assert.deepEqual((await sent()).map((c) => c.text?.split("\n")[0]), ["Our picks:", "Tea", "Mug"]);
    });

    test("is 404 when none of the products can be sent, and 400 for a bad list", async () => {
      const { a, params } = await shop();
      assert.equal((await apiCall(SEND_PRODUCTS, a.apiKey, { method: "POST", params, body: { product_ids: [999_999] } })).status, 404);
      for (const body of [{}, { product_ids: [] }, { product_ids: Array.from({ length: 11 }, (_, i) => i + 1) }, { product_ids: ["x"] }]) {
        assert.equal((await apiCall(SEND_PRODUCTS, a.apiKey, { method: "POST", params, body })).status, 400, JSON.stringify(body));
      }
      assert.equal((await sent()).length, 0);
    });
  });
});
