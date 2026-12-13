import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, parseId, readJson } from "@/lib/api";
import { cartJson } from "@/lib/api-json";
import { contactApi } from "@/lib/api-store";
import { setQuantity } from "@/lib/commerce";

type Ctx = { params: Promise<{ id: string; productId: string }> };

/** PUT /api/v1/contacts/:id/cart/items/:productId { quantity } — set a line to an exact quantity; 0 removes it. */
export async function PUT(request: Request, { params }: Ctx) {
  return contactApi(request, params, async (_ws, contact) => {
    const productId = parseId((await params).productId);
    if (productId === null) return apiError(404, "Product not found", { code: "not_found" });
    const parsed = z.object({ quantity: z.number() }).safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, "Send { quantity }");
    return NextResponse.json({ data: cartJson(await setQuantity(contact, productId, parsed.data.quantity)) });
  });
}

/** DELETE /api/v1/contacts/:id/cart/items/:productId — remove the line. */
export async function DELETE(request: Request, { params }: Ctx) {
  return contactApi(request, params, async (_ws, contact) => {
    const productId = parseId((await params).productId);
    if (productId === null) return apiError(404, "Product not found", { code: "not_found" });
    return NextResponse.json({ data: cartJson(await setQuantity(contact, productId, 0)) });
  });
}
