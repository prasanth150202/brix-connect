import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { addToCart, checkout, CommerceError, getOrder, cancelOrder, markPaid, setDiscount, setStatus } from "./commerce";

const codeOf = (code: string) => (e: unknown) => e instanceof CommerceError && e.code === code;

describe("order lifecycle", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  /** A shop with one 100.00 product (stock 10), and a pending order for two of them plus 49.00 shipping. */
  async function placed() {
    const { wl } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id, { shippingFlatMinor: 4_900 });
    const contact = await makeContact(ws.id);
    const product = await makeProduct(ws.id, { priceMinor: 10_000, stock: 10 });
    await addToCart(contact, product.id, 2);
    const order = await checkout(contact);
    return { wl, ws, contact, product, order };
  }
  const stockOf = async (id: number) => (await db.select().from(schema.products).where(eq(schema.products.id, id)))[0].stock;
  const events = async () =>
    (await db.select().from(schema.jobs).where(eq(schema.jobs.type, "webhook.deliver")))
      .map((j) => (j.payload as { body: { event: string } }).body.event)
      .sort();
  async function subscribe(workspaceId: number) {
    await db.insert(schema.webhookEndpoints).values({
      workspaceId,
      url: "https://example.com/hook",
      secret: "x",
      events: ["order.created", "order.paid", "order.updated"],
    });
  }

  describe("getOrder", () => {
    test("returns the order with its lines, and nothing from another account", async () => {
      const { wl, ws, order } = await placed();
      const found = await getOrder(ws.id, order.id);
      assert.equal(found.items.length, 1);
      assert.equal(found.totalMinor, 24_900);
      const other = await makeWorkspace(wl.id);
      await assert.rejects(getOrder(other.id, order.id), codeOf("not_found"));
      await assert.rejects(getOrder(ws.id, 999_999), codeOf("not_found"));
    });
  });

  describe("markPaid", () => {
    test("records when it was paid without touching the delivery status", async () => {
      const { ws, order } = await placed();
      const paid = await markPaid(ws.id, order.id);
      assert.ok(paid.paidAt instanceof Date);
      assert.equal(paid.status, "pending");
    });

    test("paying twice keeps the first time and announces it once", async () => {
      const { ws, order } = await placed();
      await subscribe(ws.id);
      const first = await markPaid(ws.id, order.id);
      const second = await markPaid(ws.id, order.id);
      assert.equal(second.paidAt!.getTime(), first.paidAt!.getTime());
      assert.deepEqual(await events(), ["order.paid"]);
    });

    test("a cancelled order can't be paid, and another account can't pay it", async () => {
      const { wl, ws, order } = await placed();
      await cancelOrder(ws.id, order.id);
      await assert.rejects(markPaid(ws.id, order.id), codeOf("invalid_transition"));
      const other = await makeWorkspace(wl.id);
      await assert.rejects(markPaid(other.id, order.id), codeOf("not_found"));
    });
  });

  describe("setStatus", () => {
    test("moves forward through processing, shipped and completed", async () => {
      const { ws, order } = await placed();
      for (const status of ["processing", "shipped", "completed"] as const) {
        assert.equal((await setStatus(ws.id, order.id, status)).status, status);
      }
    });

    test("can skip ahead, but never go back or leave a finished order", async () => {
      const { ws, order } = await placed();
      await setStatus(ws.id, order.id, "shipped");
      await assert.rejects(setStatus(ws.id, order.id, "processing"), codeOf("invalid_transition"));
      await assert.rejects(setStatus(ws.id, order.id, "pending"), codeOf("invalid_transition"));
      await setStatus(ws.id, order.id, "completed");
      await assert.rejects(setStatus(ws.id, order.id, "shipped"), codeOf("invalid_transition"));
      await assert.rejects(setStatus(ws.id, order.id, "cancelled"), codeOf("invalid_transition"));
    });

    test("setting the same status again changes nothing and announces nothing", async () => {
      const { ws, order } = await placed();
      await subscribe(ws.id);
      await setStatus(ws.id, order.id, "processing");
      await setStatus(ws.id, order.id, "processing");
      assert.deepEqual(await events(), ["order.updated"]);
    });

    test("'cancelled' goes through cancelOrder so stock comes back", async () => {
      const { ws, product, order } = await placed();
      assert.equal(await stockOf(product.id), 8);
      assert.equal((await setStatus(ws.id, order.id, "cancelled")).status, "cancelled");
      assert.equal(await stockOf(product.id), 10);
    });

    test("another account's order is not found", async () => {
      const { wl, order } = await placed();
      await assert.rejects(setStatus((await makeWorkspace(wl.id)).id, order.id, "shipped"), codeOf("not_found"));
    });
  });

  describe("cancelOrder", () => {
    test("restores stock for tracked products only, and keeps a paid order's payment record", async () => {
      const { ws, contact, product, order } = await placed();
      const untracked = await makeProduct(ws.id, { stock: null });
      await addToCart(contact, untracked.id, 3);
      const second = await checkout(contact);
      await markPaid(ws.id, order.id);
      const cancelled = await cancelOrder(ws.id, order.id);
      assert.equal(cancelled.status, "cancelled");
      assert.ok(cancelled.paidAt, "refunding is a manual step, so the payment stays on record");
      assert.equal(await stockOf(product.id), 10);
      await cancelOrder(ws.id, second.id);
      assert.equal(await stockOf(untracked.id), null);
    });

    test("cancelling twice restores stock once and announces once", async () => {
      const { ws, product, order } = await placed();
      await subscribe(ws.id);
      await cancelOrder(ws.id, order.id);
      await cancelOrder(ws.id, order.id);
      assert.equal(await stockOf(product.id), 10);
      assert.deepEqual(await events(), ["order.updated"]);
    });

    test("two simultaneous cancels still restore stock once", async () => {
      const { ws, product, order } = await placed();
      await Promise.all([cancelOrder(ws.id, order.id), cancelOrder(ws.id, order.id)]);
      assert.equal(await stockOf(product.id), 10);
    });

    test("a completed order can't be cancelled", async () => {
      const { ws, order } = await placed();
      await setStatus(ws.id, order.id, "completed");
      await assert.rejects(cancelOrder(ws.id, order.id), codeOf("invalid_transition"));
    });

    test("another account can't cancel it", async () => {
      const { wl, product, order } = await placed();
      await assert.rejects(cancelOrder((await makeWorkspace(wl.id)).id, order.id), codeOf("not_found"));
      assert.equal(await stockOf(product.id), 8);
    });
  });

  describe("setDiscount", () => {
    test("takes the discount off the total", async () => {
      const { ws, order } = await placed();
      const updated = await setDiscount(ws.id, order.id, 5_000);
      assert.deepEqual([updated.subtotalMinor, updated.shippingMinor, updated.discountMinor, updated.totalMinor], [20_000, 4_900, 5_000, 19_900]);
      assert.equal((await setDiscount(ws.id, order.id, 0)).totalMinor, 24_900);
    });

    test("must be a whole, non-negative amount no bigger than the items", async () => {
      const { ws, order } = await placed();
      for (const bad of [-1, 1.5, 20_001, Number.NaN]) await assert.rejects(setDiscount(ws.id, order.id, bad), codeOf("invalid_amount"), `${bad}`);
      assert.equal((await setDiscount(ws.id, order.id, 20_000)).totalMinor, 4_900);
    });

    test("can't change what was already paid, or a cancelled or finished order", async () => {
      const { ws, contact, product, order } = await placed();
      await markPaid(ws.id, order.id);
      await assert.rejects(setDiscount(ws.id, order.id, 100), codeOf("invalid_transition"));
      await addToCart(contact, product.id);
      const o2 = await checkout(contact);
      await cancelOrder(ws.id, o2.id);
      await assert.rejects(setDiscount(ws.id, o2.id, 100), codeOf("invalid_transition"));
    });
  });

  describe("webhooks", () => {
    test("checkout announces order.created with the order and contact", async () => {
      const { ws, contact } = await placed();
      await subscribe(ws.id);
      const product = await makeProduct(ws.id, { name: "Tea", priceMinor: 500 });
      await addToCart(contact, product.id);
      const order = await checkout(contact);
      const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.type, "webhook.deliver"));
      const body = (job.payload as { body: { event: string; data: { order: Record<string, unknown>; contact: { id: number } } } }).body;
      assert.equal(body.event, "order.created");
      assert.equal(body.data.order.id, order.id);
      assert.equal(body.data.order.number, order.number);
      assert.equal(body.data.order.total_minor, 5_400);
      assert.equal(body.data.order.paid, false);
      assert.deepEqual(body.data.order.items, [{ product_id: product.id, name: "Tea", unit_price_minor: 500, quantity: 1 }]);
      assert.equal(body.data.contact.id, contact.id);
    });

    test("nothing is queued when no endpoint is subscribed", async () => {
      const { ws, order } = await placed();
      await markPaid(ws.id, order.id);
      assert.deepEqual(await events(), []);
    });
  });
});
