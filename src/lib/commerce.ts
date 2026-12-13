import "server-only";
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { orderJson } from "@/lib/api-json";
import { assertFeature } from "@/lib/billing/entitlements";
import { contactJson, dispatchWebhook, hasWebhookFor } from "@/lib/webhooks";

/**
 * The store: carts and checkout. Every rule that keeps money and stock honest lives here, so the
 * dashboard, the chat flow and the public API all go through the same few functions.
 *
 * Invariants:
 *  - Everything is scoped to the contact's bot account; another account's product is "not found".
 *  - Prices are never stored in a cart. They are read when the cart is shown and when it is
 *    checked out, and an order copies them so later catalog edits don't rewrite it.
 *  - Checkout is all-or-nothing and takes stock under a row lock, so the last unit can only be sold once.
 */

type Contact = Pick<typeof schema.contacts.$inferSelect, "id" | "workspaceId">;
type Product = typeof schema.products.$inferSelect;

export type CommerceErrorCode = "not_found" | "invalid_quantity" | "insufficient_stock" | "empty_cart" | "invalid_transition" | "invalid_amount" | "invalid_input";

/** A problem the customer can understand; the message is written to be shown to them. */
export class CommerceError extends Error {
  constructor(
    readonly code: CommerceErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** The most of one product a single cart line may hold. */
export const MAX_LINE_QUANTITY = 99;

export type CartLine = { productId: number; name: string; unitPriceMinor: number; quantity: number; lineTotalMinor: number };
export type Cart = { currency: string; items: CartLine[]; subtotalMinor: number; shippingMinor: number; totalMinor: number };
export type Order = typeof schema.orders.$inferSelect & {
  items: { productId: number | null; name: string; unitPriceMinor: number; quantity: number }[];
};

/** What a customer pays for a product right now: the sale price when it is genuinely lower. */
const priceOf = (p: Pick<Product, "priceMinor" | "salePriceMinor">) =>
  p.salePriceMinor !== null && p.salePriceMinor < p.priceMinor ? p.salePriceMinor : p.priceMinor;

function checkQuantity(quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    throw new CommerceError("invalid_quantity", `Choose a quantity between 1 and ${MAX_LINE_QUANTITY}.`);
  }
}

async function loadWorkspace(workspaceId: number) {
  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  return ws;
}

/** The store must be in the account's plan; throws the usual "not in your plan" LimitError if it isn't. */
async function openStore(workspaceId: number) {
  const ws = await loadWorkspace(workspaceId);
  await assertFeature(ws, "ecommerce");
  return ws;
}

async function sellable(workspaceId: number, productId: number): Promise<Product> {
  const [p] = await db
    .select()
    .from(schema.products)
    .where(
      and(
        eq(schema.products.id, productId),
        eq(schema.products.workspaceId, workspaceId),
        eq(schema.products.active, true),
        isNull(schema.products.deletedAt),
      ),
    );
  if (!p) throw new CommerceError("not_found", "That product isn't available.");
  return p;
}

const notEnough = (p: Pick<Product, "name" | "stock">) =>
  new CommerceError("insufficient_stock", p.stock === 0 ? `${p.name} is out of stock.` : `Only ${p.stock} of ${p.name} left.`);

export async function getCart(contact: Contact): Promise<Cart> {
  const ws = await loadWorkspace(contact.workspaceId);
  const rows = await db
    .select({ product: schema.products, quantity: schema.cartItems.quantity })
    .from(schema.carts)
    .innerJoin(schema.cartItems, eq(schema.cartItems.cartId, schema.carts.id))
    .innerJoin(schema.products, eq(schema.products.id, schema.cartItems.productId))
    .where(eq(schema.carts.contactId, contact.id))
    .orderBy(asc(schema.cartItems.createdAt), asc(schema.products.id));
  const items = rows.map(({ product, quantity }) => {
    const unitPriceMinor = priceOf(product);
    return { productId: product.id, name: product.name, unitPriceMinor, quantity, lineTotalMinor: unitPriceMinor * quantity };
  });
  const subtotalMinor = items.reduce((sum, i) => sum + i.lineTotalMinor, 0);
  const shippingMinor = items.length ? ws.shippingFlatMinor : 0;
  return { currency: ws.currency, items, subtotalMinor, shippingMinor, totalMinor: subtotalMinor + shippingMinor };
}

async function cartIdFor(contact: Contact) {
  const [cart] = await db
    .insert(schema.carts)
    .values({ workspaceId: contact.workspaceId, contactId: contact.id })
    .onConflictDoUpdate({ target: schema.carts.contactId, set: { updatedAt: new Date() } })
    .returning({ id: schema.carts.id });
  return cart.id;
}

async function quantityInCart(cartId: number, productId: number) {
  const [row] = await db
    .select({ quantity: schema.cartItems.quantity })
    .from(schema.cartItems)
    .where(and(eq(schema.cartItems.cartId, cartId), eq(schema.cartItems.productId, productId)));
  return row?.quantity ?? 0;
}

/** Add `quantity` of a product to the contact's cart (adding again increases the line). */
export async function addToCart(contact: Contact, productId: number, quantity = 1): Promise<Cart> {
  checkQuantity(quantity);
  await openStore(contact.workspaceId);
  const product = await sellable(contact.workspaceId, productId);
  const cartId = await cartIdFor(contact);
  const wanted = (await quantityInCart(cartId, productId)) + quantity;
  checkQuantity(wanted);
  if (product.stock !== null && wanted > product.stock) throw notEnough(product);
  await db
    .insert(schema.cartItems)
    .values({ cartId, productId, quantity })
    .onConflictDoUpdate({
      target: [schema.cartItems.cartId, schema.cartItems.productId],
      set: { quantity: sql`${schema.cartItems.quantity} + ${quantity}` },
    });
  return getCart(contact);
}

/** Set a line to an exact quantity; 0 removes it. */
export async function setQuantity(contact: Contact, productId: number, quantity: number): Promise<Cart> {
  if (quantity === 0) {
    const cartId = await cartIdFor(contact);
    await db.delete(schema.cartItems).where(and(eq(schema.cartItems.cartId, cartId), eq(schema.cartItems.productId, productId)));
    return getCart(contact);
  }
  checkQuantity(quantity);
  await openStore(contact.workspaceId);
  const product = await sellable(contact.workspaceId, productId);
  if (product.stock !== null && quantity > product.stock) throw notEnough(product);
  const cartId = await cartIdFor(contact);
  await db
    .insert(schema.cartItems)
    .values({ cartId, productId, quantity })
    .onConflictDoUpdate({ target: [schema.cartItems.cartId, schema.cartItems.productId], set: { quantity } });
  return getCart(contact);
}

export async function clearCart(contact: Contact): Promise<Cart> {
  await db
    .delete(schema.cartItems)
    .where(inArray(schema.cartItems.cartId, db.select({ id: schema.carts.id }).from(schema.carts).where(eq(schema.carts.contactId, contact.id))));
  return getCart(contact);
}

/**
 * Turn the contact's cart into an order. Prices are read now, stock is taken now, and the cart is
 * emptied, all in one transaction: if any line can't be fulfilled nothing changes.
 */
export async function checkout(contact: Contact, opts: { note?: string } = {}): Promise<Order> {
  await openStore(contact.workspaceId);
  const placed = await db.transaction(async (tx) => {
    const lines = await tx
      .select({ productId: schema.cartItems.productId, quantity: schema.cartItems.quantity })
      .from(schema.carts)
      .innerJoin(schema.cartItems, eq(schema.cartItems.cartId, schema.carts.id))
      .where(eq(schema.carts.contactId, contact.id));
    if (lines.length === 0) throw new CommerceError("empty_cart", "Your cart is empty.");

    // Lock the products in a fixed order, so two checkouts can't deadlock and the last unit is sold once.
    const products = await tx
      .select()
      .from(schema.products)
      .where(
        and(
          inArray(schema.products.id, lines.map((l) => l.productId)),
          eq(schema.products.workspaceId, contact.workspaceId),
          eq(schema.products.active, true),
          isNull(schema.products.deletedAt),
        ),
      )
      .orderBy(asc(schema.products.id))
      .for("update");
    const byId = new Map(products.map((p) => [p.id, p]));

    for (const line of lines) {
      const p = byId.get(line.productId);
      if (!p) throw new CommerceError("not_found", "Something in your cart isn't available any more.");
      if (p.stock !== null && line.quantity > p.stock) throw notEnough(p);
    }
    for (const line of lines) {
      if (byId.get(line.productId)!.stock !== null) {
        await tx
          .update(schema.products)
          .set({ stock: sql`${schema.products.stock} - ${line.quantity}` })
          .where(eq(schema.products.id, line.productId));
      }
    }

    const items = lines.map((l) => {
      const p = byId.get(l.productId)!;
      return { productId: p.id, name: p.name, unitPriceMinor: priceOf(p), quantity: l.quantity };
    });
    const subtotalMinor = items.reduce((sum, i) => sum + i.unitPriceMinor * i.quantity, 0);

    const [ws] = await tx
      .update(schema.workspaces)
      .set({ orderCounter: sql`${schema.workspaces.orderCounter} + 1` })
      .where(eq(schema.workspaces.id, contact.workspaceId))
      .returning({ number: schema.workspaces.orderCounter, currency: schema.workspaces.currency, shipping: schema.workspaces.shippingFlatMinor });

    const [order] = await tx
      .insert(schema.orders)
      .values({
        workspaceId: contact.workspaceId,
        contactId: contact.id,
        number: ws.number,
        currency: ws.currency,
        subtotalMinor,
        shippingMinor: ws.shipping,
        discountMinor: 0,
        totalMinor: subtotalMinor + ws.shipping,
        note: opts.note?.trim() || null,
      })
      .returning();
    await tx.insert(schema.orderItems).values(items.map((i) => ({ ...i, orderId: order.id })));
    await tx
      .delete(schema.cartItems)
      .where(inArray(schema.cartItems.cartId, tx.select({ id: schema.carts.id }).from(schema.carts).where(eq(schema.carts.contactId, contact.id))));
    return { ...order, items };
  });
  await announce("order.created", placed);
  return placed;
}

/* ---------------- Order lifecycle ---------------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Payment is tracked apart from delivery: `paidAt` says whether money arrived, `status` where the parcel is. */
const STATUS_ORDER = ["pending", "processing", "shipped", "completed"] as const;

const orderNotFound = () => new CommerceError("not_found", "That order doesn't exist.");

async function itemsOf(tx: Tx | typeof db, orderId: number): Promise<Order["items"]> {
  const rows = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).orderBy(asc(schema.orderItems.id));
  return rows.map((r) => ({ productId: r.productId, name: r.name, unitPriceMinor: r.unitPriceMinor, quantity: r.quantity }));
}

/** Read an order inside a transaction, holding its row so concurrent changes line up one after another. */
async function lockOrder(tx: Tx, workspaceId: number, orderId: number) {
  const [o] = await tx
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.workspaceId, workspaceId)))
    .for("update");
  if (!o) throw orderNotFound();
  return o;
}

/** Tell subscribed webhook endpoints. Runs after the change has been committed. */
async function announce(event: "order.created" | "order.paid" | "order.updated", order: Order) {
  if (!(await hasWebhookFor(order.workspaceId, event))) return;
  const contact = order.contactId ? (await db.select().from(schema.contacts).where(eq(schema.contacts.id, order.contactId)))[0] : undefined;
  await dispatchWebhook(order.workspaceId, event, { order: orderJson(order), contact: contact ? contactJson(contact) : null });
}

/** Run a change on one locked order. Return `changed: false` for a no-op, which announces nothing. */
async function change(
  workspaceId: number,
  orderId: number,
  event: "order.paid" | "order.updated",
  apply: (tx: Tx, order: typeof schema.orders.$inferSelect) => Promise<Partial<typeof schema.orders.$inferInsert> | null>,
): Promise<Order> {
  const { order, changed } = await db.transaction(async (tx) => {
    const current = await lockOrder(tx, workspaceId, orderId);
    const patch = await apply(tx, current);
    if (!patch) return { order: { ...current, items: await itemsOf(tx, orderId) }, changed: false };
    const [updated] = await tx.update(schema.orders).set(patch).where(eq(schema.orders.id, orderId)).returning();
    return { order: { ...updated, items: await itemsOf(tx, orderId) }, changed: true };
  });
  if (changed) await announce(event, order);
  return order;
}

/** Orders of one bot account, oldest first, `limit` at a time (pass the last id as `after` for the next page). */
export async function listOrders(
  workspaceId: number,
  f: { contactId?: number; status?: (typeof schema.orderStatus.enumValues)[number]; paid?: boolean; after?: number; limit?: number } = {},
): Promise<{ orders: Order[]; nextAfter: number | null }> {
  const limit = Math.min(100, Math.max(1, f.limit ?? 50));
  const rows = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.workspaceId, workspaceId),
        gt(schema.orders.id, f.after ?? 0),
        f.contactId ? eq(schema.orders.contactId, f.contactId) : undefined,
        f.status ? eq(schema.orders.status, f.status) : undefined,
        f.paid === undefined ? undefined : f.paid ? isNotNull(schema.orders.paidAt) : isNull(schema.orders.paidAt),
      ),
    )
    .orderBy(asc(schema.orders.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const lines = page.length
    ? await db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, page.map((o) => o.id))).orderBy(asc(schema.orderItems.id))
    : [];
  const orders = page.map((o) => ({
    ...o,
    items: lines.filter((l) => l.orderId === o.id).map((l) => ({ productId: l.productId, name: l.name, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity })),
  }));
  return { orders, nextAfter: rows.length > limit ? page.at(-1)!.id : null };
}

export async function getOrder(workspaceId: number, orderId: number): Promise<Order> {
  const [o] = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.workspaceId, workspaceId)));
  if (!o) throw orderNotFound();
  return { ...o, items: await itemsOf(db, orderId) };
}

/** Record that the order has been paid. Paying again keeps the first time. */
export function markPaid(workspaceId: number, orderId: number) {
  return change(workspaceId, orderId, "order.paid", async (_tx, o) => {
    if (o.status === "cancelled") throw new CommerceError("invalid_transition", "A cancelled order can't be paid.");
    return o.paidAt ? null : { paidAt: new Date() };
  });
}

/** Move an order forward (pending → processing → shipped → completed). It never goes back. */
export function setStatus(workspaceId: number, orderId: number, status: (typeof schema.orderStatus.enumValues)[number]) {
  if (status === "cancelled") return cancelOrder(workspaceId, orderId);
  return change(workspaceId, orderId, "order.updated", async (_tx, o) => {
    if (o.status === status) return null;
    const from = STATUS_ORDER.indexOf(o.status as (typeof STATUS_ORDER)[number]);
    if (from < 0 || STATUS_ORDER.indexOf(status) < from) {
      throw new CommerceError("invalid_transition", `An order that is ${o.status} can't go back to ${status}.`);
    }
    return { status };
  });
}

/** Cancel an order that hasn't been completed, putting its stock back. A payment already taken stays on record. */
export function cancelOrder(workspaceId: number, orderId: number) {
  return change(workspaceId, orderId, "order.updated", async (tx, o) => {
    if (o.status === "cancelled") return null;
    if (o.status === "completed") throw new CommerceError("invalid_transition", "A completed order can't be cancelled.");
    for (const item of await itemsOf(tx, orderId)) {
      if (item.productId === null) continue;
      await tx
        .update(schema.products)
        .set({ stock: sql`${schema.products.stock} + ${item.quantity}` })
        .where(and(eq(schema.products.id, item.productId), sql`${schema.products.stock} is not null`));
    }
    return { status: "cancelled" as const };
  });
}

/** A manual discount, in minor units, up to the value of the items. Only while the order is unpaid and open. */
export function setDiscount(workspaceId: number, orderId: number, discountMinor: number) {
  return change(workspaceId, orderId, "order.updated", async (_tx, o) => {
    if (o.paidAt || (o.status !== "pending" && o.status !== "processing")) {
      throw new CommerceError("invalid_transition", "The discount can only change on an unpaid order that is still open.");
    }
    if (!Number.isInteger(discountMinor) || discountMinor < 0 || discountMinor > o.subtotalMinor) {
      throw new CommerceError("invalid_amount", "The discount must be a whole amount between zero and the value of the items.");
    }
    if (discountMinor === o.discountMinor) return null;
    return { discountMinor, totalMinor: o.subtotalMinor + o.shippingMinor - discountMinor };
  });
}
