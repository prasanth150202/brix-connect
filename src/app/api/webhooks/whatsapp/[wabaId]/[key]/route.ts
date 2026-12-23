import { NextResponse, type NextRequest } from "next/server";
import { enqueueForChannels } from "@/lib/channels/inbound";
import { parseWhatsAppWebhook } from "@/lib/channels/whatsapp";
import { validCallbackKey } from "@/lib/channels/whatsapp-callback";

/**
 * Private callback for one WhatsApp business account (see whatsapp-callback.ts). Meta sends messages and
 * delivery statuses here; everything else, such as template reviews, still goes to the app's common URL.
 */
type Context = { params: Promise<{ wabaId: string; key: string }> };

/** Meta's check when the URL is registered. */
export async function GET(request: NextRequest, { params }: Context) {
  const { wabaId, key } = await params;
  const q = request.nextUrl.searchParams;
  if (!validCallbackKey(wabaId, key) || q.get("hub.mode") !== "subscribe" || q.get("hub.verify_token") !== key) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { wabaId, key } = await params;
  if (!validCallbackKey(wabaId, key)) return new Response("Forbidden", { status: 403 });
  const body = (await request.json().catch(() => null)) as { object?: string; entry?: { id?: string }[] } | null;
  if (!body) return new Response("Bad JSON", { status: 400 });

  if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
    // This URL only speaks for its own account.
    const own = { ...body, entry: body.entry.filter((e) => String(e?.id) === wabaId) };
    await enqueueForChannels(parseWhatsAppWebhook(own).map((e) => ({ ...e, type: "whatsapp" as const })), { wabaId });
  }
  return NextResponse.json({ ok: true });
}
