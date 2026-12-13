import { NextResponse } from "next/server";
import { apiError, parseId } from "@/lib/api";
import { orderJson } from "@/lib/api-json";
import { storeApi } from "@/lib/api-store";
import { cancelOrder } from "@/lib/commerce";

/** POST /api/v1/orders/:id/cancel — cancel an order that isn't completed; its stock goes back on sale. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    return id === null ? apiError(404, "Order not found", { code: "not_found" }) : NextResponse.json({ data: orderJson(await cancelOrder(ws.id, id)) });
  });
}
