import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { CommerceError } from "@/lib/commerce";

/**
 * Managing what the store sells: products, categories and the store's own settings.
 * Everything is scoped to one bot account, and bad input comes back as a CommerceError("invalid_input")
 * whose message is written for the person editing the catalog.
 */

const MAX_MINOR = 99_999_999_999;
const blankToNull = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .nullish()
    .transform((v) => v || null);

const productSchema = z
  .object({
    name: z.string().trim().min(1, "Give the product a name.").max(120, "The name can be at most 120 characters."),
    shortDescription: blankToNull(300, "The description"),
    imageUrl: blankToNull(2000, "The image link").refine((v) => v === null || (/^https?:\/\//i.test(v) && URL.canParse(v)), "The image link must start with http:// or https://"),
    priceMinor: z.number().int("Enter a valid price.").min(0, "The price can't be negative.").max(MAX_MINOR, "That price is too large."),
    salePriceMinor: z.number().int("Enter a valid sale price.").min(0, "The sale price can't be negative.").max(MAX_MINOR).nullable(),
    stock: z.number().int("Stock must be a whole number.").min(0, "Stock can't be negative.").max(1_000_000, "That stock number is too large.").nullable(),
    active: z.boolean(),
    categoryId: z.number().int().positive().nullable(),
  })
  .refine((p) => p.salePriceMinor === null || p.salePriceMinor < p.priceMinor, { message: "The sale price must be lower than the price.", path: ["salePriceMinor"] });

export type ProductInput = z.input<typeof productSchema>;

function parse<T extends z.ZodType>(schemaOf: T, input: unknown): z.output<T> {
  const r = schemaOf.safeParse(input);
  if (!r.success) throw new CommerceError("invalid_input", r.error.issues[0].message);
  return r.data;
}

/** Create a product (`productId` null) or update one of this account's live products. */
export async function saveProduct(workspaceId: number, productId: number | null, input: ProductInput) {
  const data = parse(productSchema, input);
  if (data.categoryId !== null) {
    const [cat] = await db
      .select({ id: schema.productCategories.id })
      .from(schema.productCategories)
      .where(and(eq(schema.productCategories.id, data.categoryId), eq(schema.productCategories.workspaceId, workspaceId)));
    if (!cat) throw new CommerceError("invalid_input", "That category doesn't exist.");
  }
  if (productId === null) {
    const [p] = await db.insert(schema.products).values({ ...data, workspaceId }).returning();
    return p;
  }
  const [p] = await db
    .update(schema.products)
    .set(data)
    .where(and(eq(schema.products.id, productId), eq(schema.products.workspaceId, workspaceId), isNull(schema.products.deletedAt)))
    .returning();
  if (!p) throw new CommerceError("not_found", "That product doesn't exist.");
  return p;
}

/** Hide a product from the store. The row stays so past orders still make sense; open carts lose it. */
export async function deleteProduct(workspaceId: number, productId: number) {
  const [p] = await db
    .update(schema.products)
    .set({ deletedAt: new Date() })
    .where(and(eq(schema.products.id, productId), eq(schema.products.workspaceId, workspaceId), isNull(schema.products.deletedAt)))
    .returning({ id: schema.products.id });
  if (!p) throw new CommerceError("not_found", "That product doesn't exist.");
  await db.delete(schema.cartItems).where(eq(schema.cartItems.productId, productId));
}

/** Create a category, or return the existing one with that name. */
export async function saveCategory(workspaceId: number, rawName: string) {
  const name = parse(z.string().trim().min(1, "Give the category a name.").max(60, "The name can be at most 60 characters."), rawName);
  const [c] = await db
    .insert(schema.productCategories)
    .values({ workspaceId, name })
    .onConflictDoUpdate({ target: [schema.productCategories.workspaceId, schema.productCategories.name], set: { name } })
    .returning();
  return c;
}

export async function deleteCategory(workspaceId: number, categoryId: number) {
  const [c] = await db
    .delete(schema.productCategories)
    .where(and(eq(schema.productCategories.id, categoryId), eq(schema.productCategories.workspaceId, workspaceId)))
    .returning({ id: schema.productCategories.id });
  if (!c) throw new CommerceError("not_found", "That category doesn't exist.");
}

const settingsSchema = z.object({
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "Use a three-letter currency code, like INR or USD.").transform((v) => v.toUpperCase()),
  shippingFlatMinor: z.number().int("Enter a valid shipping cost.").min(0, "Shipping can't be negative.").max(MAX_MINOR),
});

export async function saveStoreSettings(workspaceId: number, input: z.input<typeof settingsSchema>) {
  const data = parse(settingsSchema, input);
  const [ws] = await db.update(schema.workspaces).set(data).where(eq(schema.workspaces.id, workspaceId)).returning();
  return ws;
}
