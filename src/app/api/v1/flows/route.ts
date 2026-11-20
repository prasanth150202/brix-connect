import { NextResponse } from "next/server";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiAuth } from "@/lib/api";

/** Published flows that can be started through the API. */
export async function GET(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const rows = await db
    .select({ id: schema.flows.id, name: schema.flows.name, version: schema.flows.publishedVersion })
    .from(schema.flows)
    .where(and(eq(schema.flows.workspaceId, auth.workspace.id), isNull(schema.flows.deletedAt), sql`${schema.flows.published} is not null`))
    .orderBy(asc(schema.flows.name));
  return NextResponse.json({ data: rows });
}
