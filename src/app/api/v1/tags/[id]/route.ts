import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiAuth, apiError, parseId } from "@/lib/api";
import { tagJson } from "@/lib/api-json";

async function loadTag(workspaceId: number, rawId: string) {
  const id = parseId(rawId);
  if (id === null) return null;
  const [tag] = await db.select().from(schema.tags).where(and(eq(schema.tags.id, id), eq(schema.tags.workspaceId, workspaceId)));
  return tag ?? null;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const tag = await loadTag(auth.workspace.id, (await params).id);
  if (!tag) return apiError(404, "Tag not found");
  return NextResponse.json({ data: tagJson(tag) });
}

/** DELETE /api/v1/tags/:id — deletes the tag and removes it from every contact. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const tag = await loadTag(auth.workspace.id, (await params).id);
  if (!tag) return apiError(404, "Tag not found");
  await db.delete(schema.tags).where(eq(schema.tags.id, tag.id));
  return new Response(null, { status: 204 });
}
