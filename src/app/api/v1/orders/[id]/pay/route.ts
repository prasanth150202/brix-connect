import { NextResponse } from "next/server";
import { apiError, parseId } from "@/lib/api";
import { orderJson } from "@/lib/api-json";
import { storeApi } from "@/lib/api-store";
import { markPaid } from "@/lib/commerce";

/** POST /api/v1/orders/:id/pay — record that the order has been paid (paying again keeps the first time). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    return id === null ? apiError(404, "Order not found", { code: "not_found" }) : NextResponse.json({ data: orderJson(await markPaid(ws.id, id)) });
  });
}
