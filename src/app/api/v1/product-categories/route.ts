import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiError, readJson } from "@/lib/api";
import { categoryJson } from "@/lib/api-json";
import { storeApi } from "@/lib/api-store";
import { saveCategory } from "@/lib/catalog";

export async function GET(request: Request) {
  return storeApi(request, async (ws) => {
    const rows = await db.select().from(schema.productCategories).where(eq(schema.productCategories.workspaceId, ws.id)).orderBy(asc(schema.productCategories.name));
    return NextResponse.json({ data: rows.map(categoryJson) });
  });
}

/** POST /api/v1/product-categories { name } — creates it (201), or returns the existing one (200). */
export async function POST(request: Request) {
  return storeApi(request, async (ws) => {
    const body = (await readJson(request)) as { name?: unknown } | null;
    if (typeof body?.name !== "string") return apiError(400, "Send { name }");
    const name = body.name.trim();
    const [existing] = await db
      .select()
      .from(schema.productCategories)
      .where(and(eq(schema.productCategories.workspaceId, ws.id), eq(schema.productCategories.name, name)));
    if (existing) return NextResponse.json({ data: categoryJson(existing) });
    return NextResponse.json({ data: categoryJson(await saveCategory(ws.id, name)) }, { status: 201 });
  });
}
