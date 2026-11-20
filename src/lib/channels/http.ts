import "server-only";

export type ApiResult<T = Record<string, unknown>> = { ok: true; data: T } | { ok: false; error: string; status?: number };

/** JSON request with a timeout; provider errors are flattened into a readable message. */
export async function callJson<T = Record<string, unknown>>(
  url: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    const d = data as { error?: { message?: string; code?: number; error_user_msg?: string }; ok?: boolean; description?: string } | null;
    // Meta: { error: { message, code } }. Telegram: { ok: false, description }.
    if (!res.ok || d?.error || d?.ok === false) {
      const msg = d?.error?.error_user_msg || d?.error?.message || d?.description || text.slice(0, 200) || res.statusText;
      const code = d?.error?.code ? ` (code ${d.error.code})` : "";
      return { ok: false, error: `${msg}${code}`, status: res.status };
    }
    return { ok: true, data: data as T };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export const graphUrl = (path: string) =>
  `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${process.env.META_GRAPH_VERSION || "v23.0"}/${path.replace(/^\//, "")}`;

export const truncate = (s: string | undefined, n: number) => (s && s.length > n ? s.slice(0, n - 1) + "…" : (s ?? ""));
