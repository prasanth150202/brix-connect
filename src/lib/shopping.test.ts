import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { handleInbound } from "@/lib/engine";
import { conversationFor } from "@/lib/messages";
import { stripAccountRefs, type FlowGraph } from "@/lib/flows/types";
import { addToCart, getCart } from "@/lib/commerce";
import { dbReady, makeContact, makeProduct, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";

describe("shopping in chat", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function shop(over: Partial<typeof schema.workspaces.$inferInsert> = {}) {
    const { wl } = await makeWhitelabel();
    const created = await makeWorkspace(wl.id, { shippingFlatMinor: 4_900, ...over });
    const workspace = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, created.id)))[0];
    const contact = await makeContact(workspace.id, { fields: { address: "12 MG Road" } });
    const conversation = await conversationFor(contact);
    const tea = await makeProduct(workspace.id, { name: "Masala tea", priceMinor: 25_000, salePriceMinor: 19_950, stock: 10, shortDescription: "100g loose leaf" });
    const press = (input: { kind: "button"; buttonId: string; title: string } | { kind: "text"; text: string }) =>
      handleInbound({ workspace, contact, conversation, input, isNewContact: false });
    const tap = (buttonId: string, title = "x") => press({ kind: "button", buttonId, title });
    /** What the bot said, oldest first. */
    const said = async () =>
      (await db.select().from(schema.messages).where(eq(schema.messages.direction, "out")).orderBy(asc(schema.messages.id))).map((m) => ({
        ...m.content,
        sender: m.senderType,
      }));
    return { wl, workspace, contact, conversation, tea, press, tap, said };
  }

  /** A published flow the contact starts by typing `keyword`. */
  async function flowOn(workspaceId: number, keyword: string, nodes: FlowGraph["nodes"], edges: FlowGraph["edges"] = []) {
    const graph: FlowGraph = { version: 1, nodes: [{ id: "s", type: "start", position: { x: 0, y: 0 }, data: { keywords: [], match: "exact" } }, ...nodes], edges: [{ id: "e0", source: "s", sourceHandle: "next", target: nodes[0].id }, ...edges] };
    const [flow] = await db.insert(schema.flows).values({ workspaceId, name: "Shop", draft: graph, published: graph, publishedVersion: 1 }).returning();
    await db.insert(schema.keywordTriggers).values({ workspaceId, keywords: [keyword], flowId: flow.id });
    return flow;
  }
  const pos = { x: 0, y: 0 };

  describe("buttons", () => {
    test("Add to cart puts the product in the cart and shows the cart with checkout buttons", async () => {
      const { contact, tea, tap, said } = await shop();
      await tap(`cart:add:${tea.id}`);
      assert.equal((await getCart(contact)).items[0].quantity, 1);
      const [reply] = await said();
      assert.match(reply.text!, /Added Masala tea/);
      assert.match(reply.text!, /1 × Masala tea — ₹199\.50/);
      assert.match(reply.text!, /Shipping: ₹49\.00/);
      assert.match(reply.text!, /Total: ₹248\.50/);
      assert.deepEqual(reply.buttons, [{ id: "cart:checkout", title: "Checkout" }, { id: "cart:clear", title: "Empty cart" }]);
      assert.equal(reply.sender, "bot");
    });

    test("tapping again adds another one", async () => {
      const { contact, tea, tap } = await shop();
      await tap(`cart:add:${tea.id}`);
      await tap(`cart:add:${tea.id}`);
      assert.equal((await getCart(contact)).items[0].quantity, 2);
    });

    test("an unavailable product gets a friendly reply and nothing is added", async () => {
      const { wl, workspace, contact, tap, said } = await shop();
      const soldOut = await makeProduct(workspace.id, { name: "Rare tea", stock: 0 });
      const theirs = await makeProduct((await makeWorkspace(wl.id)).id, { name: "Theirs" });
      await tap(`cart:add:${soldOut.id}`);
      await tap(`cart:add:${theirs.id}`);
      await tap("cart:add:abc");
      const replies = await said();
      assert.match(replies[0].text!, /Rare tea is out of stock/);
      assert.match(replies[1].text!, /isn't available/);
      assert.equal(replies.length, 2, "a malformed id is ignored, not answered");
      assert.equal((await getCart(contact)).items.length, 0);
    });

    test("View cart shows what's in it, or says it's empty", async () => {
      const { contact, tea, tap, said } = await shop();
      await tap("cart:view");
      assert.equal((await said())[0].text, "Your cart is empty.");
      await addToCart(contact, tea.id, 2);
      await tap("cart:view");
      const text = (await said())[1].text!;
      assert.match(text, /2 × Masala tea — ₹399\.00/);
      assert.match(text, /Total: ₹448\.00/);
    });

    test("Checkout places the order, thanks the customer and tells the team", async () => {
      const { workspace, contact, tea, tap, said } = await shop();
      await addToCart(contact, tea.id, 2);
      await tap("cart:checkout");
      const [order] = await db.select().from(schema.orders);
      assert.equal(order.number, 1);
      assert.equal(order.totalMinor, 44_800);
      assert.equal(order.workspaceId, workspace.id);
      assert.equal((await getCart(contact)).items.length, 0);
      assert.equal((await db.select().from(schema.products).where(eq(schema.products.id, tea.id)))[0].stock, 8);
      const replies = await said();
      const thanks = replies.find((r) => r.sender === "bot")!;
      assert.match(thanks.text!, /order #1 is placed/);
      assert.match(thanks.text!, /₹448\.00/);
      const teamNote = replies.find((r) => r.sender === "system")!;
      assert.equal(teamNote.type, "event");
      assert.match(teamNote.text!, /Order #1 placed/);
    });

    test("Checkout with an empty cart doesn't create an order", async () => {
      const { tap, said } = await shop();
      await tap("cart:checkout");
      assert.equal((await said())[0].text, "Your cart is empty.");
      assert.equal((await db.select().from(schema.orders)).length, 0);
    });

    test("Checkout that fails on stock tells the customer and keeps the cart", async () => {
      const { contact, tea, tap, said } = await shop();
      await addToCart(contact, tea.id, 5);
      await db.update(schema.products).set({ stock: 2 }).where(eq(schema.products.id, tea.id));
      await tap("cart:checkout");
      assert.match((await said())[0].text!, /Only 2 of Masala tea left/);
      assert.equal((await getCart(contact)).items[0].quantity, 5);
      assert.equal((await db.select().from(schema.orders)).length, 0);
    });

    test("Empty cart clears it", async () => {
      const { contact, tea, tap, said } = await shop();
      await addToCart(contact, tea.id);
      await tap("cart:clear");
      assert.equal((await getCart(contact)).items.length, 0);
      assert.match((await said())[0].text!, /emptied/i);
    });

    test("an account without the store feature gets a polite refusal and no cart", async () => {
      const { wl } = await makeWhitelabel();
      const [plan] = await db
        .insert(schema.plans)
        .values({ whitelabelId: wl.id, name: "Starter", isDefault: true, limits: { contacts: null, channels: null, members: null }, features: { ...ALL_FEATURES, ecommerce: false } })
        .returning();
      const created = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
      const workspace = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, created.id)))[0];
      const contact = await makeContact(workspace.id);
      const conversation = await conversationFor(contact);
      const p = await makeProduct(workspace.id);
      await handleInbound({ workspace, contact, conversation, input: { kind: "button", buttonId: `cart:add:${p.id}`, title: "Add" }, isNewContact: false });
      const [reply] = await db.select().from(schema.messages).where(eq(schema.messages.direction, "out"));
      assert.match(reply.content.text!, /isn't available right now/);
      assert.equal((await db.select().from(schema.cartItems)).length, 0);
    });

    test("tapping a cart button doesn't derail a flow that is waiting for an answer", async () => {
      const { workspace, contact, tea, tap } = await shop();
      const flow = await flowOn(workspace.id, "hi", [{ id: "m", type: "message", position: pos, data: { blocks: [{ type: "text", text: "Ready?" }], buttons: [{ id: "yes", title: "Yes" }] } }]);
      await db.insert(schema.contactFlowState).values({ contactId: contact.id, flowId: flow.id, flowVersion: 1, nodeId: "m", wait: { kind: "buttons" } });
      await tap(`cart:add:${tea.id}`);
      assert.equal((await db.select().from(schema.contactFlowState)).length, 1);
    });
  });

  describe("Show products node", () => {
    const productsNode = (data: Partial<{ text: string; categoryId: number }> = {}) =>
      ({ id: "p", type: "products", position: pos, data: { text: "Here's what we have:", categoryId: 0, ...data } }) as FlowGraph["nodes"][number];

    test("sends the intro then one card per product, each with an Add to cart button", async () => {
      const { workspace, press, said } = await shop();
      await makeProduct(workspace.id, { name: "Mug", priceMinor: 40_000, imageUrl: "https://cdn.example.com/mug.jpg", stock: null });
      await flowOn(workspace.id, "shop", [productsNode()]);
      await press({ kind: "text", text: "shop" });
      const [intro, tea, mug] = await said();
      assert.equal(intro.text, "Here's what we have:");
      assert.equal(tea.type, "text");
      assert.equal(tea.text, "Masala tea\n₹199.50 (was ₹250.00)\n100g loose leaf");
      assert.equal(tea.buttons![0].title, "Add to cart");
      assert.match(tea.buttons![0].id, /^cart:add:\d+$/);
      assert.deepEqual([mug.type, mug.url, mug.caption], ["image", "https://cdn.example.com/mug.jpg", "Mug\n₹400.00"]);
    });

    test("leaves out hidden, deleted and sold-out products, and other accounts' products", async () => {
      const { wl, workspace, press, said } = await shop();
      await makeProduct(workspace.id, { name: "Hidden", active: false });
      await makeProduct(workspace.id, { name: "Deleted", deletedAt: new Date() });
      await makeProduct(workspace.id, { name: "Sold out", stock: 0 });
      await makeProduct((await makeWorkspace(wl.id)).id, { name: "Theirs" });
      await flowOn(workspace.id, "shop", [productsNode()]);
      await press({ kind: "text", text: "shop" });
      assert.deepEqual((await said()).slice(1).map((m) => m.text?.split("\n")[0]), ["Masala tea"]);
    });

    test("can be limited to one category", async () => {
      const { workspace, press, said } = await shop();
      const [cat] = await db.insert(schema.productCategories).values({ workspaceId: workspace.id, name: "Mugs" }).returning();
      await makeProduct(workspace.id, { name: "Mug", categoryId: cat.id });
      await flowOn(workspace.id, "shop", [productsNode({ categoryId: cat.id })]);
      await press({ kind: "text", text: "shop" });
      assert.deepEqual((await said()).slice(1).map((m) => m.text?.split("\n")[0]), ["Mug"]);
    });

    test("shows at most ten, and says so when nothing is on sale", async () => {
      const { workspace, press, said } = await shop();
      for (let i = 0; i < 12; i++) await makeProduct(workspace.id, { name: `P${i}` });
      await flowOn(workspace.id, "shop", [productsNode()]);
      await press({ kind: "text", text: "shop" });
      assert.equal((await said()).length, 11);
      await db.update(schema.products).set({ active: false });
      await press({ kind: "text", text: "shop" });
      assert.match((await said()).at(-1)!.text!, /nothing on sale right now/i);
    });

    test("continues to the next step after the cards", async () => {
      const { workspace, press, said } = await shop();
      const after = { id: "t", type: "message", position: pos, data: { blocks: [{ type: "text", text: "Tap Add to cart on anything you like." }], buttons: [] } } as FlowGraph["nodes"][number];
      await flowOn(workspace.id, "shop", [productsNode(), after], [{ id: "e1", source: "p", sourceHandle: "next", target: "t" }]);
      await press({ kind: "text", text: "shop" });
      assert.equal((await said()).at(-1)!.text, "Tap Add to cart on anything you like.");
    });
  });

  describe("Checkout node", () => {
    const checkoutNode = (note = "") => ({ id: "c", type: "checkout", position: pos, data: { note } }) as FlowGraph["nodes"][number];

    test("places the order with the note filled in from the contact's details", async () => {
      const { workspace, contact, tea, press, said } = await shop();
      await addToCart(contact, tea.id);
      await flowOn(workspace.id, "buy", [checkoutNode("Deliver to {{address}}")]);
      await press({ kind: "text", text: "buy" });
      const [order] = await db.select().from(schema.orders);
      assert.equal(order.note, "Deliver to 12 MG Road");
      assert.match((await said())[0].text!, /order #1 is placed/);
    });

    test("with an empty cart says so and the flow carries on", async () => {
      const { workspace, press, said } = await shop();
      const after = { id: "t", type: "message", position: pos, data: { blocks: [{ type: "text", text: "Anything else?" }], buttons: [] } } as FlowGraph["nodes"][number];
      await flowOn(workspace.id, "buy", [checkoutNode(), after], [{ id: "e1", source: "c", sourceHandle: "next", target: "t" }]);
      await press({ kind: "text", text: "buy" });
      assert.deepEqual((await said()).map((m) => m.text), ["Your cart is empty.", "Anything else?"]);
      assert.equal((await db.select().from(schema.orders)).length, 0);
    });
  });

  test("templates don't carry one account's category into another", () => {
    const graph: FlowGraph = { version: 1, nodes: [{ id: "p", type: "products", position: pos, data: { text: "x", categoryId: 7 } }], edges: [] };
    const stripped = stripAccountRefs(graph).nodes[0];
    assert.equal(stripped.type === "products" && stripped.data.categoryId, 0);
  });
});
