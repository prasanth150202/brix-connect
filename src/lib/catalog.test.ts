import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { addToCart, CommerceError, getCart } from "./commerce";
import { deleteCategory, deleteProduct, saveCategory, saveProduct, saveStoreSettings } from "./catalog";

const codeOf = (code: string) => (e: unknown) => e instanceof CommerceError && e.code === code;
const valid = { name: "Masala tea", shortDescription: "100g", imageUrl: "https://cdn.example.com/tea.jpg", priceMinor: 25_000, salePriceMinor: null, stock: 10, active: true, categoryId: null };

describe("the catalog", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function shop() {
    const { wl } = await makeWhitelabel();
    return { wl, ws: await makeWorkspace(wl.id) };
  }

  describe("saveProduct", () => {
    test("creates a product, then updates it in place", async () => {
      const { ws } = await shop();
      const p = await saveProduct(ws.id, null, valid);
      assert.equal(p.name, "Masala tea");
      assert.equal(p.workspaceId, ws.id);
      const edited = await saveProduct(ws.id, p.id, { ...valid, name: "Chai", priceMinor: 30_000, stock: null });
      assert.deepEqual([edited.id, edited.name, edited.priceMinor, edited.stock], [p.id, "Chai", 30_000, null]);
      assert.equal((await db.select().from(schema.products)).length, 1);
    });

    test("rejects bad input with a message a person can act on", async () => {
      const { ws } = await shop();
      const bad = [
        { name: "  " },
        { name: "x".repeat(121) },
        { shortDescription: "x".repeat(301) },
        { imageUrl: "javascript:alert(1)" },
        { imageUrl: "not a url" },
        { priceMinor: -1 },
        { priceMinor: 1.5 },
        { salePriceMinor: 25_000 },
        { salePriceMinor: 30_000 },
        { salePriceMinor: -5 },
        { stock: -1 },
        { stock: 2.5 },
      ];
      for (const over of bad) await assert.rejects(saveProduct(ws.id, null, { ...valid, ...over }), codeOf("invalid_input"), JSON.stringify(over));
      assert.equal((await db.select().from(schema.products)).length, 0);
    });

    test("trims text and turns blanks into nothing", async () => {
      const { ws } = await shop();
      const p = await saveProduct(ws.id, null, { ...valid, name: "  Tea  ", shortDescription: "  ", imageUrl: "" });
      assert.deepEqual([p.name, p.shortDescription, p.imageUrl], ["Tea", null, null]);
    });

    test("only accepts a category from the same account", async () => {
      const { wl, ws } = await shop();
      const other = await makeWorkspace(wl.id);
      const mine = await saveCategory(ws.id, "Tea");
      const theirs = await saveCategory(other.id, "Tea");
      assert.equal((await saveProduct(ws.id, null, { ...valid, categoryId: mine.id })).categoryId, mine.id);
      await assert.rejects(saveProduct(ws.id, null, { ...valid, categoryId: theirs.id }), codeOf("invalid_input"));
    });

    test("can't edit another account's product", async () => {
      const { wl, ws } = await shop();
      const other = await makeWorkspace(wl.id);
      const theirs = await makeProduct(other.id, { name: "Theirs" });
      await assert.rejects(saveProduct(ws.id, theirs.id, valid), codeOf("not_found"));
      assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, theirs.id)))[0].name, "Theirs");
    });

    test("a deleted product can't be edited back to life", async () => {
      const { ws } = await shop();
      const p = await makeProduct(ws.id, { deletedAt: new Date() });
      await assert.rejects(saveProduct(ws.id, p.id, valid), codeOf("not_found"));
    });
  });

  describe("deleteProduct", () => {
    test("hides it, keeps past orders intact and pulls it out of open carts", async () => {
      const { ws } = await shop();
      const contact = await makeContact(ws.id);
      const keep = await makeProduct(ws.id, { name: "Keep" });
      const gone = await makeProduct(ws.id, { name: "Gone" });
      await addToCart(contact, keep.id);
      await addToCart(contact, gone.id);
      await deleteProduct(ws.id, gone.id);
      assert.deepEqual((await getCart(contact)).items.map((i) => i.name), ["Keep"]);
      const [row] = await db.select().from(schema.products).where(eq(schema.products.id, gone.id));
      assert.ok(row.deletedAt, "kept as a row so order history still points at it");
      await assert.rejects(addToCart(contact, gone.id), codeOf("not_found"));
    });

    test("another account's product is not found and untouched", async () => {
      const { wl, ws } = await shop();
      const theirs = await makeProduct((await makeWorkspace(wl.id)).id);
      await assert.rejects(deleteProduct(ws.id, theirs.id), codeOf("not_found"));
      assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, theirs.id)))[0].deletedAt, null);
    });
  });

  describe("categories", () => {
    test("saving the same name twice gives the same category", async () => {
      const { ws } = await shop();
      const a = await saveCategory(ws.id, "Tea");
      const b = await saveCategory(ws.id, "  Tea ");
      assert.equal(a.id, b.id);
    });

    test("names must be 1–60 characters", async () => {
      const { ws } = await shop();
      for (const bad of ["", "   ", "x".repeat(61)]) await assert.rejects(saveCategory(ws.id, bad), codeOf("invalid_input"));
    });

    test("deleting one leaves its products uncategorised, and only works within the account", async () => {
      const { wl, ws } = await shop();
      const cat = await saveCategory(ws.id, "Tea");
      const p = await makeProduct(ws.id, { categoryId: cat.id });
      await assert.rejects(deleteCategory((await makeWorkspace(wl.id)).id, cat.id), codeOf("not_found"));
      await deleteCategory(ws.id, cat.id);
      assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, p.id)))[0].categoryId, null);
    });
  });

  describe("saveStoreSettings", () => {
    test("stores the currency (upper-cased) and flat shipping", async () => {
      const { ws } = await shop();
      const s = await saveStoreSettings(ws.id, { currency: "usd", shippingFlatMinor: 500 });
      assert.deepEqual([s.currency, s.shippingFlatMinor], ["USD", 500]);
    });

    test("rejects an unknown currency or a negative or fractional shipping cost", async () => {
      const { ws } = await shop();
      for (const bad of [{ currency: "RUPEES", shippingFlatMinor: 0 }, { currency: "12$", shippingFlatMinor: 0 }, { currency: "INR", shippingFlatMinor: -1 }, { currency: "INR", shippingFlatMinor: 1.5 }]) {
        await assert.rejects(saveStoreSettings(ws.id, bad), codeOf("invalid_input"), JSON.stringify(bad));
      }
    });
  });
});
