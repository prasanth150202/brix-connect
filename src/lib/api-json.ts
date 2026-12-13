import type { schema } from "@/db";
import type { Order } from "@/lib/commerce";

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
