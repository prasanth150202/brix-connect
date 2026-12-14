import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { apiAuth, apiError, readJson } from "@/lib/api";
import { customFieldJson } from "@/lib/api-json";

/** GET /api/v1/custom-fields — the field definitions contacts can carry values for. */
export async function GET(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const rows = await db.select().from(schema.customFields).where(eq(schema.customFields.workspaceId, auth.workspace.id)).orderBy(asc(schema.customFields.name));
  return NextResponse.json({ data: rows.map(customFieldJson) });
}

const bodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.enum(schema.fieldType.enumValues).default("text"),
  description: z.string().trim().max(300).optional(),
});

/** POST /api/v1/custom-fields — define a field (idempotent: an existing one is returned with 200). */
export async function POST(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return apiError(400, parsed.error.issues[0].message, { path: parsed.error.issues[0].path });
  const { name, type, description } = parsed.data;
  const [created] = await db
    .insert(schema.customFields)
    .values({ workspaceId: auth.workspace.id, name, type, description })
    .onConflictDoNothing()
    .returning();
  if (created) return NextResponse.json({ data: customFieldJson(created) }, { status: 201 });
  const [existing] = await db
    .select()
    .from(schema.customFields)
    .where(and(eq(schema.customFields.workspaceId, auth.workspace.id), eq(schema.customFields.name, name)));
  return NextResponse.json({ data: customFieldJson(existing) });
}
