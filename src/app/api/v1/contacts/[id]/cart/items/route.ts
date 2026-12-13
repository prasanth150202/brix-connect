import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson } from "@/lib/api";
import { cartJson } from "@/lib/api-json";
import { contactApi } from "@/lib/api-store";
import { addToCart } from "@/lib/commerce";

const body = z.object({ product_id: z.number().int().positive(), quantity: z.number().default(1) });

/** POST /api/v1/contacts/:id/cart/items { product_id, quantity? } — add to the cart (adds up with what's there). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return contactApi(request, params, async (_ws, contact) => {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, "Send { product_id, quantity? }");
    return NextResponse.json({ data: cartJson(await addToCart(contact, parsed.data.product_id, parsed.data.quantity)) });
  });
}
