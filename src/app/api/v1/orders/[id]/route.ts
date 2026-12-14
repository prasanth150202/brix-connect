import { NextResponse } from "next/server";
import { z } from "zod";
import { schema } from "@/db";
import { apiError, parseId, readJson } from "@/lib/api";
import { orderJson } from "@/lib/api-json";
import { storeApi } from "@/lib/api-store";
import { getOrder, setDiscount, setStatus } from "@/lib/commerce";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => apiError(404, "Order not found", { code: "not_found" });

export async function GET(request: Request, { params }: Ctx) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    return id === null ? notFound() : NextResponse.json({ data: orderJson(await getOrder(ws.id, id)) });
  });
}

const patch = z
  .object({ status: z.enum(schema.orderStatus.enumValues).optional(), discount_minor: z.number().optional() })
  .refine((v) => v.status !== undefined || v.discount_minor !== undefined, { message: "Send status and/or discount_minor" });

/**
 * PATCH /api/v1/orders/:id { status?, discount_minor? } — move the order forward (processing, shipped, completed;
 * "cancelled" cancels it) and/or set the discount. Statuses never go back. Payment has its own endpoint.
 */
export async function PATCH(request: Request, { params }: Ctx) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    if (id === null) return notFound();
    const parsed = patch.safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, parsed.error.issues[0].message);
    let order = await getOrder(ws.id, id);
    if (parsed.data.discount_minor !== undefined) order = await setDiscount(ws.id, id, parsed.data.discount_minor);
    if (parsed.data.status !== undefined) order = await setStatus(ws.id, id, parsed.data.status);
    return NextResponse.json({ data: orderJson(order) });
  });
}
