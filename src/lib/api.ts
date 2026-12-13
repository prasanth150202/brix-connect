import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { rateLimit } from "./rate-limit";

type Workspace = typeof schema.workspaces.$inferSelect;

const MAX_PER_MINUTE = 120;

export function apiError(status: number, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: { message, ...extra } }, { status });
}

/**
 * Authenticate a public API request with the bot account's API key:
 * `Authorization: Bearer <key>` (or `?api_key=` for tools that can't set headers).
 */
export async function apiAuth(request: Request): Promise<{ workspace: Workspace } | { response: Response }> {
  const header = request.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : new URL(request.url).searchParams.get("api_key") ?? "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return { response: apiError(401, "Missing or malformed API key") };

  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.apiKey, key), isNull(schema.workspaces.deletedAt)));
  // Compare anyway so timing doesn't reveal whether the lookup matched.
  const ok = !!ws && timingSafeEqual(Buffer.from(ws.apiKey), Buffer.from(key.padEnd(ws.apiKey.length).slice(0, ws.apiKey.length)));
  if (!ws || !ok) return { response: apiError(401, "Invalid API key") };
  if (!ws.active) return { response: apiError(403, "This bot account is deactivated") };

  if (!(await rateLimit(`api:${ws.id}`, MAX_PER_MINUTE, 60))) {
    const res = apiError(429, "Rate limit exceeded (120 requests per minute)");
    res.headers.set("retry-after", String(60 - (Math.floor(Date.now() / 1000) % 60)));
    return { response: res };
  }
  return { workspace: ws };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** A positive integer id from a URL segment, or null. */
export function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function loadContact(workspaceId: number, rawId: string) {
  const id = parseId(rawId);
  if (id === null) return null;
  const [c] = await db
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.id, id), eq(schema.contacts.workspaceId, workspaceId)));
  return c ?? null;
}
