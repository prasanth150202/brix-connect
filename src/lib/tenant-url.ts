import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { publicBaseUrl } from "@/lib/env";

/**
 * Public base URL for links we send to contacts (booking pages, etc.), on the
 * reseller's own primary domain so their brand is what customers see.
 */
export async function platformOrigin(whitelabelId: number): Promise<string> {
  const [d] = await db
    .select({ host: schema.domains.host })
    .from(schema.domains)
    .where(and(eq(schema.domains.whitelabelId, whitelabelId), eq(schema.domains.isPrimary, true)))
    .limit(1);
  const fallback = publicBaseUrl() ?? "http://localhost:3000";
  if (!d) return fallback;
  if (process.env.NODE_ENV !== "production") return `http://${d.host}:${process.env.PORT ?? "3000"}`;
  return `https://${d.host}`;
}
