import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson } from "@/lib/api";
import { orderJson } from "@/lib/api-json";
import { contactApi } from "@/lib/api-store";
import { checkout } from "@/lib/commerce";

const body = z.object({ note: z.string().max(1000).optional() }).nullish();

/**
 * POST /api/v1/contacts/:id/checkout { note? } — turn the cart into an order (201).
 * 409 `empty_cart` or `insufficient_stock` when it can't be placed; nothing changes then.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return contactApi(request, params, async (_ws, contact) => {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, "note must be text of at most 1000 characters");
    return NextResponse.json({ data: orderJson(await checkout(contact, { note: parsed.data?.note })) }, { status: 201 });
  });
}
