/** Channel-neutral shape of what a webhook told us. Stored in inbound_events.payload. */
export type NormalizedEvent =
  | {
      kind: "message";
      /** The contact's id on the channel: WhatsApp number, PSID, IGSID, Telegram chat id. */
      externalId: string;
      profileName?: string;
      phone?: string;
      providerMessageId: string;
      input:
        | { kind: "text"; text: string }
        | { kind: "button"; buttonId: string; title: string }
        | { kind: "media"; mediaType: "image" | "video" | "audio" | "file" | "sticker" | "location" | "other"; caption?: string; raw?: unknown };
      /** Telegram callback queries must be acknowledged. */
      callbackQueryId?: string;
    }
  | {
      kind: "status";
      providerMessageId: string;
      status: "sent" | "delivered" | "read" | "failed";
      error?: string;
    };
