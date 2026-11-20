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
      /** Entry-point code from a link (m.me ?ref=, ig.me ?ref=, t.me ?start=). */
      ref?: string;
      /** Instagram: the message replies to, or mentions us in, a story. */
      trigger?: "story_reply" | "story_mention";
    }
  | {
      kind: "comment";
      platform: "messenger" | "instagram";
      commentId: string;
      postId: string;
      text: string;
      fromId: string;
      fromName: string;
    }
  | {
      kind: "status";
      providerMessageId: string;
      status: "sent" | "delivered" | "read" | "failed";
      error?: string;
    };
