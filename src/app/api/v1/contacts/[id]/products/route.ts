import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJson } from "@/lib/api";
import { contactApi } from "@/lib/api-store";
import { conversationFor } from "@/lib/messages";
import { sellableProducts, showProducts } from "@/lib/shopping";

const body = z.object({ product_ids: z.array(z.number().int().positive()).min(1).max(10), text: z.string().max(1000).optional() });

/**
 * POST /api/v1/contacts/:id/products { product_ids, text? } — send product cards (each with an Add to cart
 * button) in the contact's chat. Products that are hidden, deleted, sold out or not yours are skipped and reported.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return contactApi(request, params, async (ws, contact) => {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return apiError(400, "Send { product_ids: [1–10 ids], text? }");
    const ids = [...new Set(parsed.data.product_ids)];
    const sendable = await sellableProducts(ws.id, { productIds: ids });
    if (sendable.length === 0) return apiError(404, "None of those products can be sent", { code: "not_found" });
    await showProducts({ workspace: ws, contact, conversation: await conversationFor(contact) }, { text: parsed.data.text ?? "", productIds: sendable.map((p) => p.id) });
    const sent = new Set(sendable.map((p) => p.id));
    return NextResponse.json({ data: { sent: sendable.length, skipped_ids: ids.filter((id) => !sent.has(id)) } });
  });
}
