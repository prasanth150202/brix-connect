# E-commerce plan

Decisions (agreed): native catalog and orders in Brix, no Shopify/WooCommerce sync; orders are paid
manually (COD / bank transfer) with online payment links as a later step; customers shop in chat through
product cards with an "Add to cart" button; it is a plan feature; one currency per account, money stored
in the smallest unit, optional flat shipping and a manual discount, no tax engine or coupons; products have a
flat category, a stock count and an on/off switch, no variants.

## Model (migration `0007_commerce.sql`)

- `product_categories` (workspace, name, unique per workspace)
- `products` (workspace, category?, name, short_description, image_url, price_minor, sale_price_minor?, stock int?, active, soft delete)
  - `stock = null` means untracked; otherwise it can't go below 0.
- `carts` (one per contact) and `cart_items` (product, quantity)
- `orders` (workspace, contact, number per workspace, currency, subtotal/shipping/discount/total minor,
  `status`: pending | processing | shipped | completed | cancelled, `paid_at` nullable, note)
- `order_items` (name, unit price and quantity copied at checkout, so later price edits don't change history)
- `workspaces.currency` (ISO code) and `workspaces.shipping_flat_minor`

Payment is separate from fulfilment: `paid_at` is set by "mark as paid", status tracks delivery.

## Deep module: `src/lib/commerce.ts`

Interface: `addToCart`, `setQuantity`, `removeFromCart`, `clearCart`, `checkout(contact)`, `markPaid`,
`setStatus`, `cancelOrder`. Invariants live here and nowhere else: stock is decremented atomically in the
checkout transaction (never oversold), cancelling restores stock, inactive or out-of-stock products can't
be added, totals are computed server-side, everything is scoped to the workspace.
The seam under test is this module plus the route handlers, against the real test database.

## Slices (test first, in this order)

1. `ecommerce` plan feature (`plan-features.ts`) and gating via `assertFeature`.
2. Schema, migration, `commerce.ts` cart + checkout with stock and totals.
3. Order lifecycle: mark paid, status changes, cancel with stock restore, `order.created` / `order.paid` webhooks.
4. Dashboard: Products (list, create, edit, stock, on/off, categories), Orders (list, detail, status, mark paid), store settings (currency, flat shipping).
5. Chat: product cards (image + price + "Add to cart" button, button id `cart:add:<productId>`), cart summary and
   checkout buttons, handled in the engine's button path; flow-builder nodes "Show products" and "Checkout".
6. Public API: `/products`, `/products/:id`, `/contacts/:id/cart` (+ items), `/contacts/:id/orders`,
   `/orders/:id` (+ `pay`, `status`), `POST /contacts/:id/products` to send product cards.

## Out of scope for now

Online payment links (merchant's own Razorpay keys), coupons, tax, variants, external store sync,
WhatsApp native catalog messages.

## Risks to check while building

- How the engine routes button replies today (slice 5 depends on it).
- WhatsApp allows 3 reply buttons per message, so cards use one button each.
- Migration numbering if other branches add migrations in parallel.
