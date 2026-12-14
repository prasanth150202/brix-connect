import "server-only";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { LimitError } from "@/lib/billing/entitlements";
import { addToCart, checkout, clearCart, CommerceError, getCart, type Cart } from "@/lib/commerce";
import { formatMinor } from "@/lib/money";
import { sendOutbound, type Contact, type Conversation, type MessageContent } from "@/lib/messages";

/**
 * Shopping from inside a chat: product cards with an "Add to cart" button, a cart summary, checkout.
 * It speaks to the customer; every rule about carts, stock and orders stays in `commerce.ts`.
 *
 * Button ids are `cart:add:<productId>`, `cart:view`, `cart:checkout` and `cart:clear`. They are
 * handled wherever the customer taps them, even on an old card or while a flow is waiting.
 */

type Shopper = { workspace: typeof schema.workspaces.$inferSelect; contact: Contact; conversation: Conversation };

export const MAX_CARDS = 10;
const CART_BUTTONS = [
  { id: "cart:checkout", title: "Checkout" },
  { id: "cart:clear", title: "Empty cart" },
];

export const isShoppingButton = (buttonId: string) => /^cart:(add:\d+|view|checkout|clear)$/.test(buttonId);

const say = (s: Shopper, content: MessageContent) => sendOutbound(s.conversation, content, { type: "bot" });

/** Run a shopping step; a problem the customer can fix is said to them rather than thrown. */
async function guarded(s: Shopper, step: () => Promise<void>) {
  try {
    await step();
  } catch (e) {
    if (e instanceof CommerceError) await say(s, { type: "text", text: e.message });
    else if (e instanceof LimitError) await say(s, { type: "text", text: "Shopping isn't available right now." });
    else throw e;
  }
}

function cartText(cart: Cart) {
  const money = (n: number) => formatMinor(n, cart.currency);
  const lines = cart.items.map((i) => `${i.quantity} × ${i.name} — ${money(i.lineTotalMinor)}`);
  if (cart.shippingMinor > 0) lines.push(`Shipping: ${money(cart.shippingMinor)}`);
  lines.push(`Total: ${money(cart.totalMinor)}`);
  return `Your cart:\n${lines.join("\n")}`;
}

const sayCart = (s: Shopper, cart: Cart, lead = "") => say(s, { type: "text", text: lead + cartText(cart), buttons: CART_BUTTONS });

/** Place the order for the customer's cart and thank them; the team sees a note in the inbox. */
export async function placeOrderInChat(s: Shopper, note = "") {
  await guarded(s, async () => {
    const order = await checkout(s.contact, { note });
    const total = formatMinor(order.totalMinor, order.currency);
    await say(s, { type: "text", text: `Thank you! Your order #${order.number} is placed. Total: ${total}.\nWe'll be in touch about payment and delivery.` });
    await sendOutbound(s.conversation, { type: "event", text: `Order #${order.number} placed · ${total}` }, { type: "system" });
  });
}

/** Handle a tap on a cart button. Returns false if the id isn't one of ours. */
export async function handleShoppingButton(s: Shopper, buttonId: string): Promise<boolean> {
  if (!isShoppingButton(buttonId)) return false;
  const [, action, arg] = buttonId.split(":");
  await guarded(s, async () => {
    if (action === "add") {
      const cart = await addToCart(s.contact, Number(arg));
      const added = cart.items.find((i) => i.productId === Number(arg))!;
      await sayCart(s, cart, `Added ${added.name}.\n\n`);
    } else if (action === "view") {
      const cart = await getCart(s.contact);
      if (cart.items.length === 0) await say(s, { type: "text", text: "Your cart is empty." });
      else await sayCart(s, cart);
    } else if (action === "clear") {
      await clearCart(s.contact);
      await say(s, { type: "text", text: "Your cart is emptied." });
    } else {
      await placeOrderInChat(s);
    }
  });
  return true;
}

/** Products a customer can buy right now (on sale, not deleted, in stock), at most ten. */
export async function sellableProducts(workspaceId: number, f: { categoryId?: number | null; productIds?: number[] } = {}) {
  return db
    .select()
    .from(schema.products)
    .where(
      and(
        eq(schema.products.workspaceId, workspaceId),
        eq(schema.products.active, true),
        isNull(schema.products.deletedAt),
        or(isNull(schema.products.stock), gt(schema.products.stock, 0)),
        f.categoryId ? eq(schema.products.categoryId, f.categoryId) : undefined,
        f.productIds ? inArray(schema.products.id, f.productIds) : undefined,
      ),
    )
    .orderBy(asc(schema.products.id))
    .limit(MAX_CARDS);
}

/** Send an intro and a card for each product that can be bought right now (up to ten). */
export async function showProducts(s: Shopper, opts: { text: string; categoryId?: number | null; productIds?: number[] }) {
  await guarded(s, async () => {
    const products = await sellableProducts(s.workspace.id, opts);
    if (products.length === 0) {
      await say(s, { type: "text", text: "There's nothing on sale right now. Please check back soon." });
      return;
    }
    if (opts.text.trim()) await say(s, { type: "text", text: opts.text });
    for (const p of products) {
      const onSale = p.salePriceMinor !== null && p.salePriceMinor < p.priceMinor;
      const price = onSale
        ? `${formatMinor(p.salePriceMinor!, s.workspace.currency)} (was ${formatMinor(p.priceMinor, s.workspace.currency)})`
        : formatMinor(p.priceMinor, s.workspace.currency);
      const text = [p.name, price, p.shortDescription].filter(Boolean).join("\n");
      const buttons = [{ id: `cart:add:${p.id}`, title: "Add to cart" }];
      await say(s, p.imageUrl ? { type: "image", url: p.imageUrl, caption: text, buttons } : { type: "text", text, buttons });
    }
  });
}
