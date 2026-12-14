import type { schema } from "@/db";
import type { Cart, Order } from "@/lib/commerce";

/** Public JSON shapes for the REST API, kept apart from the database rows. */
export const tagJson = (t: typeof schema.tags.$inferSelect) => ({ id: t.id, name: t.name, created_at: t.createdAt });

export const customFieldJson = (f: typeof schema.customFields.$inferSelect) => ({
  id: f.id,
  name: f.name,
  type: f.type,
  description: f.description,
  created_at: f.createdAt,
});

/** Money is always an integer in the currency's smallest unit (paise, cents): `total_minor: 24900` is 249.00. */
export const orderJson = (o: Order) => ({
  id: o.id,
  number: o.number,
  contact_id: o.contactId,
  status: o.status,
  paid: o.paidAt !== null,
  paid_at: o.paidAt?.toISOString() ?? null,
  currency: o.currency,
  subtotal_minor: o.subtotalMinor,
  shipping_minor: o.shippingMinor,
  discount_minor: o.discountMinor,
  total_minor: o.totalMinor,
  note: o.note,
  items: o.items.map((i) => ({ product_id: i.productId, name: i.name, unit_price_minor: i.unitPriceMinor, quantity: i.quantity })),
  created_at: o.createdAt.toISOString(),
});

export const productJson = (p: typeof schema.products.$inferSelect) => ({
  id: p.id,
  name: p.name,
  description: p.shortDescription,
  image_url: p.imageUrl,
  price_minor: p.priceMinor,
  sale_price_minor: p.salePriceMinor,
  /** What a customer pays now: the sale price when it is lower than the price. */
  effective_price_minor: p.salePriceMinor !== null && p.salePriceMinor < p.priceMinor ? p.salePriceMinor : p.priceMinor,
  /** null = stock is not tracked. */
  stock: p.stock,
  active: p.active,
  category_id: p.categoryId,
  created_at: p.createdAt.toISOString(),
});

export const categoryJson = (c: typeof schema.productCategories.$inferSelect) => ({ id: c.id, name: c.name, created_at: c.createdAt.toISOString() });

export const cartJson = (c: Cart) => ({
  currency: c.currency,
  items: c.items.map((i) => ({ product_id: i.productId, name: i.name, unit_price_minor: i.unitPriceMinor, quantity: i.quantity, line_total_minor: i.lineTotalMinor })),
  subtotal_minor: c.subtotalMinor,
  shipping_minor: c.shippingMinor,
  total_minor: c.totalMinor,
});
