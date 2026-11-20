import "server-only";
import { pg } from "@/db";

/**
 * Small change notifications. Browsers receive these over SSE and refetch what
 * changed, so payloads carry ids only (Postgres NOTIFY is limited to 8 KB).
 */
export type RealtimeEvent =
  | { type: "message"; conversationId: number; messageId: number }
  | { type: "conversation"; conversationId: number };

const channelFor = (workspaceId: number) => `ws_${workspaceId}`;

export async function publish(workspaceId: number, event: RealtimeEvent): Promise<void> {
  await pg.notify(channelFor(workspaceId), JSON.stringify(event));
}

export async function subscribe(workspaceId: number, onEvent: (e: RealtimeEvent) => void) {
  const { unlisten } = await pg.listen(channelFor(workspaceId), (payload) => {
    try {
      onEvent(JSON.parse(payload) as RealtimeEvent);
    } catch {
      /* ignore malformed payloads */
    }
  });
  return unlisten;
}

/**
 * Server-Sent Events response for a workspace's events, optionally filtered.
 * Closes the subscription when the client disconnects.
 */
export function sseResponse(
  request: Request,
  workspaceId: number,
  filter: (e: RealtimeEvent) => boolean = () => true,
): Response {
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => {
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          cleanup();
        }
      };
      write("retry: 3000\n\n");
      const unlisten = await subscribe(workspaceId, (e) => {
        if (filter(e)) write(`data: ${JSON.stringify(e)}\n\n`);
      });
      // Comment lines keep proxies from closing an idle connection.
      const ping = setInterval(() => write(": ping\n\n"), 25_000);
      cleanup = () => {
        clearInterval(ping);
        void unlisten();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      if (request.signal.aborted) cleanup();
      request.signal.addEventListener("abort", () => cleanup(), { once: true });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
