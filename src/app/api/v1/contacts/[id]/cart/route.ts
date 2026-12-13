import { NextResponse } from "next/server";
import { cartJson } from "@/lib/api-json";
import { contactApi } from "@/lib/api-store";
import { clearCart, getCart } from "@/lib/commerce";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/contacts/:id/cart — the contact's cart with totals (minor units). */
export async function GET(request: Request, { params }: Ctx) {
  return contactApi(request, params, async (_ws, contact) => NextResponse.json({ data: cartJson(await getCart(contact)) }));
}

/** DELETE /api/v1/contacts/:id/cart — empty the cart. */
export async function DELETE(request: Request, { params }: Ctx) {
  return contactApi(request, params, async (_ws, contact) => NextResponse.json({ data: cartJson(await clearCart(contact)) }));
}
