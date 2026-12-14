import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";

export type Whitelabel = typeof schema.whitelabels.$inferSelect;

/** Lowercased host without port, as the browser addressed us. */
export async function requestHost(): Promise<string> {
  const h = await headers();
  const raw = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  return raw.split(",")[0].trim().split(":")[0].toLowerCase();
}

/** Origin the browser used to reach us: https in production, http plus the dev port otherwise. */
export async function requestOrigin(): Promise<string> {
  const host = await requestHost();
  if (process.env.NODE_ENV === "production") return `https://${host}`;
  return `http://${host}:${process.env.PORT ?? "3000"}`;
}

/**
 * Resolve the white-label (reseller) serving this request from its host name.
 * In development, unknown hosts fall back to DEFAULT_WHITELABEL_SLUG so plain
 * localhost works. In production an unknown host has no tenant.
 */
export const getWhitelabel = cache(async (): Promise<Whitelabel | null> => {
  const host = await requestHost();
  const [row] = await db
    .select({ wl: schema.whitelabels })
    .from(schema.domains)
    .innerJoin(schema.whitelabels, eq(schema.domains.whitelabelId, schema.whitelabels.id))
    .where(and(eq(schema.domains.host, host), isNotNull(schema.domains.verifiedAt)))
    .limit(1);
  if (row?.wl.active) return row.wl;
  if (row) return null;

  if (process.env.NODE_ENV !== "production" && process.env.DEFAULT_WHITELABEL_SLUG) {
    const [fallback] = await db
      .select()
      .from(schema.whitelabels)
      .where(eq(schema.whitelabels.slug, process.env.DEFAULT_WHITELABEL_SLUG))
      .limit(1);
    return fallback ?? null;
  }
  return null;
});

/** Same as getWhitelabel, but a missing tenant is an error page rather than null. */
export async function requireWhitelabel(): Promise<Whitelabel> {
  const wl = await getWhitelabel();
  if (!wl) notFound();
  return wl;
}
