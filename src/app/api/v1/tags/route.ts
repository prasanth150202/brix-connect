import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { apiAuth, apiError, readJson } from "@/lib/api";
import { tagJson } from "@/lib/api-json";

/** GET /api/v1/tags — every tag on the bot account, alphabetically. */
export async function GET(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const rows = await db.select().from(schema.tags).where(eq(schema.tags.workspaceId, auth.workspace.id)).orderBy(asc(schema.tags.name));
  return NextResponse.json({ data: rows.map(tagJson) });
}

const bodySchema = z.object({ name: z.string().trim().min(1).max(100) });

/** POST /api/v1/tags — create a tag (idempotent: an existing tag is returned with 200). */
export async function POST(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, "Send { name } with 1–100 characters");
  const { name } = parsed.data;
  const [created] = await db.insert(schema.tags).values({ workspaceId: auth.workspace.id, name }).onConflictDoNothing().returning();
  if (created) return NextResponse.json({ data: tagJson(created) }, { status: 201 });
  const [existing] = await db
    .select()
    .from(schema.tags)
    .where(and(eq(schema.tags.workspaceId, auth.workspace.id), eq(schema.tags.name, name)));
  return NextResponse.json({ data: tagJson(existing) });
}
