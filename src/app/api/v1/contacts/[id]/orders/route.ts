import { NextResponse, type NextRequest } from "next/server";
import { orderJson } from "@/lib/api-json";
import { contactApi } from "@/lib/api-store";
import { listOrders } from "@/lib/commerce";

/** GET /api/v1/contacts/:id/orders?limit=&after=<id> — this contact's orders, oldest first. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return contactApi(request, params, async (ws, contact) => {
    const q = request.nextUrl.searchParams;
    const { orders, nextAfter } = await listOrders(ws.id, { contactId: contact.id, limit: Number(q.get("limit")) || undefined, after: Number(q.get("after")) || undefined });
    return NextResponse.json({ data: orders.map(orderJson), next_after: nextAfter });
  });
}
