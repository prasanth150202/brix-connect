import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { LimitError } from "@/lib/billing/entitlements";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { addToCart, checkout, clearCart, CommerceError, getCart, setQuantity } from "./commerce";

const codeOf = (code: string) => (e: unknown) => e instanceof CommerceError && e.code === code;

describe("cart and checkout", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function shop(workspaceOver: Partial<typeof schema.workspaces.$inferInsert> = {}) {
    const { wl } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id, { currency: "INR", shippingFlatMinor: 4_900, ...workspaceOver });
    const contact = await makeContact(ws.id);
    return { wl, ws, contact };
  }
  const stockOf = async (id: number) => (await db.select().from(schema.products).where(eq(schema.products.id, id)))[0].stock;

  describe("cart", () => {
    test("adding the same product twice adds up its quantity", async () => {
      const { ws, contact } = await shop();
      const tea = await makeProduct(ws.id, { name: "Tea", priceMinor: 25_000 });
      await addToCart(contact, tea.id);
      const cart = await addToCart(contact, tea.id, 2);
      assert.deepEqual(cart.items.map((i) => [i.name, i.quantity, i.lineTotalMinor]), [["Tea", 3, 75_000]]);
      assert.equal(cart.subtotalMinor, 75_000);
    });

    test("totals add the flat shipping; an empty cart has no shipping", async () => {
      const { ws, contact } = await shop();
      assert.deepEqual(await getCart(contact), { currency: "INR", items: [], subtotalMinor: 0, shippingMinor: 0, totalMinor: 0 });
      await addToCart(contact, (await makeProduct(ws.id, { priceMinor: 10_000 })).id, 2);
      const cart = await getCart(contact);
      assert.equal(cart.shippingMinor, 4_900);
      assert.equal(cart.totalMinor, 24_900);
    });

    test("a sale price below the price is what the customer pays", async () => {
      const { ws, contact } = await shop();
      const p = await makeProduct(ws.id, { priceMinor: 10_000, salePriceMinor: 7_500 });
      assert.equal((await addToCart(contact, p.id)).items[0].unitPriceMinor, 7_500);
      const higher = await makeProduct(ws.id, { priceMinor: 10_000, salePriceMinor: 12_000 });
      assert.equal((await addToCart(contact, higher.id)).items.find((i) => i.productId === higher.id)!.unitPriceMinor, 10_000);
    });

    test("setQuantity changes a line and zero removes it", async () => {
      const { ws, contact } = await shop();
      const p = await makeProduct(ws.id);
      await addToCart(contact, p.id, 5);
      assert.equal((await setQuantity(contact, p.id, 2)).items[0].quantity, 2);
      assert.equal((await setQuantity(contact, p.id, 0)).items.length, 0);
    });

    test("clearCart empties it, and each contact has their own cart", async () => {
      const { ws, contact } = await shop();
      const other = await makeContact(ws.id);
      const p = await makeProduct(ws.id);
      await addToCart(contact, p.id);
      await addToCart(other, p.id, 4);
      await clearCart(contact);
      assert.equal((await getCart(contact)).items.length, 0);
      assert.equal((await getCart(other)).items[0].quantity, 4);
    });

    test("refuses products that are missing, inactive, deleted, or another account's", async () => {
      const { wl, ws, contact } = await shop();
      const elsewhere = await makeProduct((await makeWorkspace(wl.id)).id);
      const off = await makeProduct(ws.id, { active: false });
      const gone = await makeProduct(ws.id, { deletedAt: new Date() });
      for (const id of [elsewhere.id, off.id, gone.id, 999_999]) {
        await assert.rejects(addToCart(contact, id), codeOf("not_found"), `product ${id}`);
      }
    });

    test("refuses bad quantities and more than the stock on hand", async () => {
      const { ws, contact } = await shop();
      const p = await makeProduct(ws.id, { stock: 3 });
      for (const q of [0, -1, 1.5, 1000]) await assert.rejects(addToCart(contact, p.id, q), codeOf("invalid_quantity"), `qty ${q}`);
      await addToCart(contact, p.id, 2);
      await assert.rejects(addToCart(contact, p.id, 2), codeOf("insufficient_stock"));
      assert.equal((await getCart(contact)).items[0].quantity, 2);
    });

    test("is only available on plans that include the ecommerce feature", async () => {
      const { wl } = await makeWhitelabel();
      const [plan] = await db
        .insert(schema.plans)
        .values({ whitelabelId: wl.id, name: "Starter", isDefault: true, limits: { contacts: null, channels: null, members: null }, features: { ...ALL_FEATURES, ecommerce: false } })
        .returning();
      const ws = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
      const contact = await makeContact(ws.id);
      const p = await makeProduct(ws.id);
      await assert.rejects(addToCart(contact, p.id), LimitError);
    });
  });

  describe("checkout", () => {
    test("turns the cart into an order, copies prices, clears the cart and takes stock", async () => {
      const { ws, contact } = await shop();
      const tea = await makeProduct(ws.id, { name: "Tea", priceMinor: 25_000, stock: 10 });
      const mug = await makeProduct(ws.id, { name: "Mug", priceMinor: 40_000, salePriceMinor: 35_000, stock: null });
      await addToCart(contact, tea.id, 2);
      await addToCart(contact, mug.id);
      const order = await checkout(contact, { note: "Leave at the gate" });

      assert.equal(order.number, 1);
      assert.equal(order.status, "pending");
      assert.equal(order.paidAt, null);
      assert.equal(order.currency, "INR");
      assert.deepEqual(
        [order.subtotalMinor, order.shippingMinor, order.discountMinor, order.totalMinor],
        [85_000, 4_900, 0, 89_900],
      );
      assert.equal(order.note, "Leave at the gate");
      assert.deepEqual(
        order.items.map((i) => [i.name, i.unitPriceMinor, i.quantity]).sort(),
        [["Mug", 35_000, 1], ["Tea", 25_000, 2]],
      );
      assert.equal((await getCart(contact)).items.length, 0);
      assert.equal(await stockOf(tea.id), 8);
      assert.equal(await stockOf(mug.id), null);
    });

    test("later price changes don't rewrite the order, but they do change an open cart", async () => {
      const { ws, contact } = await shop();
      const p = await makeProduct(ws.id, { priceMinor: 10_000 });
      await addToCart(contact, p.id);
      await db.update(schema.products).set({ priceMinor: 12_000 }).where(eq(schema.products.id, p.id));
      const order = await checkout(contact);
      assert.equal(order.items[0].unitPriceMinor, 12_000);
      await db.update(schema.products).set({ priceMinor: 99_000 }).where(eq(schema.products.id, p.id));
      const [stored] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
      assert.equal(stored.unitPriceMinor, 12_000);
    });

    test("an empty cart can't be checked out", async () => {
      const { contact } = await shop();
      await assert.rejects(checkout(contact), codeOf("empty_cart"));
    });

    test("order numbers count up per account, independently", async () => {
      const { wl, ws, contact } = await shop();
      const ws2 = await makeWorkspace(wl.id);
      const contact2 = await makeContact(ws2.id);
      const mk = async (w: number, c: typeof contact) => {
        await addToCart(c, (await makeProduct(w)).id);
        return (await checkout(c)).number;
      };
      assert.deepEqual([await mk(ws.id, contact), await mk(ws.id, contact), await mk(ws2.id, contact2)], [1, 2, 1]);
    });

    test("when one line is short on stock nothing is ordered and nothing is taken", async () => {
      const { ws, contact } = await shop();
      const plenty = await makeProduct(ws.id, { stock: 10 });
      const scarce = await makeProduct(ws.id, { stock: 5 });
      await addToCart(contact, plenty.id, 2);
      await addToCart(contact, scarce.id, 4);
      await db.update(schema.products).set({ stock: 1 }).where(eq(schema.products.id, scarce.id)); // sold elsewhere meanwhile
      await assert.rejects(checkout(contact), codeOf("insufficient_stock"));
      assert.equal(await stockOf(plenty.id), 10);
      assert.equal(await stockOf(scarce.id), 1);
      assert.equal((await getCart(contact)).items.length, 2);
      assert.equal((await db.select().from(schema.orders)).length, 0);
    });

    test("a product that was switched off after being added blocks checkout", async () => {
      const { ws, contact } = await shop();
      const p = await makeProduct(ws.id);
      await addToCart(contact, p.id);
      await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, p.id));
      await assert.rejects(checkout(contact), codeOf("not_found"));
    });

    test("two customers racing for the last unit: exactly one gets it", async () => {
      const { ws, contact } = await shop();
      const other = await makeContact(ws.id);
      const p = await makeProduct(ws.id, { stock: 1 });
      await addToCart(contact, p.id);
      await addToCart(other, p.id);
      const results = await Promise.allSettled([checkout(contact), checkout(other)]);
      assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
      const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.ok(codeOf("insufficient_stock")(lost.reason), "the loser gets a customer-friendly error, not a database error");
      assert.equal(await stockOf(p.id), 0);
      assert.equal((await db.select().from(schema.orders)).length, 1);
    });
  });
});
