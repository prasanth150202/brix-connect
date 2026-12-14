import { NextRequest } from "next/server";

/** Calls a public API route handler the way Next would: bearer key, JSON body, async params. */
export function apiCall<P extends Record<string, string>>(
  handler: (req: NextRequest, ctx: { params: Promise<P> }) => Promise<Response>,
  apiKey: string,
  opts: { method?: string; body?: unknown; query?: string; params?: P } = {},
) {
  const req = new NextRequest(`http://localhost/api/v1/x${opts.query ?? ""}`, {
    method: opts.method ?? "GET",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return handler(req, { params: Promise.resolve((opts.params ?? {}) as P) });
}
