import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, apiError, loadContact, readJson } from "@/lib/api";
import { conversationFor, sendOutbound, type MessageContent } from "@/lib/messages";

const httpUrl = z
  .url()
  .max(2000)
  .refine((u) => /^https?:\/\//i.test(u), "URLs must start with http:// or https://");
/** Three is what WhatsApp allows, so it works on every channel. */
const buttons = z.array(z.object({ id: z.string().trim().min(1).max(64), title: z.string().trim().min(1).max(20) })).min(1).max(3);

const bodySchema = z.union([
  z.object({ text: z.string().trim().min(1).max(4096), buttons: buttons.optional() }),
  z.object({ image: z.object({ url: httpUrl, caption: z.string().trim().max(1024).optional() }), buttons: buttons.optional() }),
  z.object({
    template: z.object({
      name: z.string().min(1).max(512),
      language: z.string().min(2).max(15),
      params: z.array(z.string().max(1000)).max(20).default([]),
    }),
  }),
]);

/**
 * POST /api/v1/contacts/:id/messages — send text, an image, either with up to three reply buttons,
 * or (WhatsApp) an approved template.
 * WhatsApp only delivers free-form text within 24 hours of the contact's last message.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, "Send { text, buttons? }, { image: { url, caption? }, buttons? } or { template: { name, language, params } }");
  if ("template" in parsed.data && contact.channelType !== "whatsapp") return apiError(422, "Templates are only for WhatsApp contacts");

  const conversation = await conversationFor(contact);
  const content: MessageContent =
    "text" in parsed.data
      ? { type: "text", text: parsed.data.text, ...(parsed.data.buttons ? { buttons: parsed.data.buttons } : {}), raw: { source: "api" } }
      : "image" in parsed.data
        ? {
            type: "image",
            url: parsed.data.image.url,
            ...(parsed.data.image.caption ? { caption: parsed.data.image.caption } : {}),
            ...(parsed.data.buttons ? { buttons: parsed.data.buttons } : {}),
            raw: { source: "api" },
          }
        : {
          type: "template" as const,
          text: `[template ${parsed.data.template.name}]`,
          raw: { source: "api", template: parsed.data.template },
        };
  const msg = await sendOutbound(conversation, content, { type: "bot" });
  return NextResponse.json(
    { data: { id: msg.id, status: msg.status, error: msg.error, channel_message_id: msg.channelMessageId } },
    { status: msg.status === "failed" ? 502 : 201 },
  );
}
