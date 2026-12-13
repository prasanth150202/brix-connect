import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, gt, ilike, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiError, readJson } from "@/lib/api";
import { productJson } from "@/lib/api-json";
import { productBody, storeApi } from "@/lib/api-store";
import { saveProduct } from "@/lib/catalog";

/** GET /api/v1/products?q=&category_id=&active=true|false&limit=&after=<id> — cursor-paginated by id. */
export async function GET(request: NextRequest) {
  return storeApi(request, async (ws) => {
    const q = request.nextUrl.searchParams;
    const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50));
    const after = Number(q.get("after")) || 0;
    const search = (q.get("q") ?? "").trim().slice(0, 100);
    const categoryId = Number(q.get("category_id")) || null;
    const active = q.get("active");
    const rows = await db
      .select()
      .from(schema.products)
      .where(
        and(
          eq(schema.products.workspaceId, ws.id),
          isNull(schema.products.deletedAt),
          gt(schema.products.id, after),
          search ? ilike(schema.products.name, `%${search.replace(/[%_\\]/g, "\\$&")}%`) : undefined,
          categoryId ? eq(schema.products.categoryId, categoryId) : undefined,
          active === "true" || active === "false" ? eq(schema.products.active, active === "true") : undefined,
        ),
      )
      .orderBy(asc(schema.products.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return NextResponse.json({ data: page.map(productJson), next_after: rows.length > limit ? page.at(-1)!.id : null });
  });
}

/** POST /api/v1/products — create a product. Money is in minor units (24900 = 249.00). */
export async function POST(request: Request) {
  return storeApi(request, async (ws) => {
    const parsed = productBody.safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, parsed.error.issues[0].message, { path: parsed.error.issues[0].path });
    const d = parsed.data;
    const product = await saveProduct(ws.id, null, {
      name: d.name,
      shortDescription: d.description ?? null,
      imageUrl: d.image_url ?? null,
      priceMinor: d.price_minor,
      salePriceMinor: d.sale_price_minor ?? null,
      stock: d.stock ?? null,
      active: d.active,
      categoryId: d.category_id ?? null,
    });
    return NextResponse.json({ data: productJson(product) }, { status: 201 });
  });
}
