import { and, eq, isNotNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { publicBaseUrl } from "@/lib/env";

/**
 * Caddy's on-demand TLS asks here before getting a certificate for a hostname.
 * Only the platform's own host and verified domains of active white-labels get certificates.
 */
export async function GET(request: NextRequest) {
  const host = (request.nextUrl.searchParams.get("domain") ?? "").toLowerCase();
  if (!host) return new Response("missing domain", { status: 400 });
  const platformHost = publicBaseUrl() ? new URL(publicBaseUrl()!).hostname : null;
  if (host === platformHost) return new Response("ok");
  const [d] = await db
    .select({ host: schema.domains.host })
    .from(schema.domains)
    .innerJoin(schema.whitelabels, eq(schema.domains.whitelabelId, schema.whitelabels.id))
    .where(and(eq(schema.domains.host, host), isNotNull(schema.domains.verifiedAt), eq(schema.whitelabels.active, true)));
  return d ? new Response("ok") : new Response("unknown domain", { status: 404 });
}
