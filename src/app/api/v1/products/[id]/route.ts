import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiError, parseId, readJson } from "@/lib/api";
import { productJson } from "@/lib/api-json";
import { productBody, storeApi } from "@/lib/api-store";
import { deleteProduct, saveProduct } from "@/lib/catalog";

type Ctx = { params: Promise<{ id: string }> };

async function load(workspaceId: number, rawId: string) {
  const id = parseId(rawId);
  if (id === null) return null;
  const [p] = await db
    .select()
    .from(schema.products)
    .where(and(eq(schema.products.id, id), eq(schema.products.workspaceId, workspaceId), isNull(schema.products.deletedAt)));
  return p ?? null;
}

export async function GET(request: Request, { params }: Ctx) {
  return storeApi(request, async (ws) => {
    const p = await load(ws.id, (await params).id);
    return p ? NextResponse.json({ data: productJson(p) }) : apiError(404, "Product not found", { code: "not_found" });
  });
}

/** PATCH /api/v1/products/:id — change any of the fields; the rest stay as they are. null clears an optional field. */
export async function PATCH(request: Request, { params }: Ctx) {
  return storeApi(request, async (ws) => {
    const p = await load(ws.id, (await params).id);
    if (!p) return apiError(404, "Product not found", { code: "not_found" });
    const parsed = productBody.partial().safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, parsed.error.issues[0].message, { path: parsed.error.issues[0].path });
    const d = parsed.data;
    const pick = <T,>(sent: T | undefined, current: T) => (sent === undefined ? current : sent);
    const updated = await saveProduct(ws.id, p.id, {
      name: pick(d.name, p.name),
      shortDescription: pick(d.description, p.shortDescription),
      imageUrl: pick(d.image_url, p.imageUrl),
      priceMinor: pick(d.price_minor, p.priceMinor),
      salePriceMinor: pick(d.sale_price_minor, p.salePriceMinor),
      stock: pick(d.stock, p.stock),
      active: pick(d.active, p.active),
      categoryId: pick(d.category_id, p.categoryId),
    });
    return NextResponse.json({ data: productJson(updated) });
  });
}

/** DELETE /api/v1/products/:id — removes it from the store and from open carts; past orders keep their lines. */
export async function DELETE(request: Request, { params }: Ctx) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    if (id === null) return apiError(404, "Product not found", { code: "not_found" });
    await deleteProduct(ws.id, id);
    return new NextResponse(null, { status: 204 });
  });
}
