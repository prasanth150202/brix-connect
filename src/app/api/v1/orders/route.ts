import { NextResponse, type NextRequest } from "next/server";
import { schema } from "@/db";
import { apiError } from "@/lib/api";
import { orderJson } from "@/lib/api-json";
import { storeApi } from "@/lib/api-store";
import { listOrders } from "@/lib/commerce";

/** GET /api/v1/orders?status=&paid=true|false&contact_id=&limit=&after=<id> — oldest first, cursor-paginated by id. */
export async function GET(request: NextRequest) {
  return storeApi(request, async (ws) => {
    const q = request.nextUrl.searchParams;
    const statusText = q.get("status");
    const status = schema.orderStatus.enumValues.find((s) => s === statusText);
    if (statusText && !status) return apiError(400, `status must be one of: ${schema.orderStatus.enumValues.join(", ")}`);
    const paid = q.get("paid");
    const { orders, nextAfter } = await listOrders(ws.id, {
      status,
      paid: paid === "true" ? true : paid === "false" ? false : undefined,
      contactId: Number(q.get("contact_id")) || undefined,
      limit: Number(q.get("limit")) || undefined,
      after: Number(q.get("after")) || undefined,
    });
    return NextResponse.json({ data: orders.map(orderJson), next_after: nextAfter });
  });
}
