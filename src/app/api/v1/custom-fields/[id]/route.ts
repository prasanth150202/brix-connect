import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiAuth, apiError, parseId } from "@/lib/api";
import { customFieldJson } from "@/lib/api-json";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const id = parseId((await params).id);
  const [field] =
    id === null
      ? []
      : await db.select().from(schema.customFields).where(and(eq(schema.customFields.id, id), eq(schema.customFields.workspaceId, auth.workspace.id)));
  if (!field) return apiError(404, "Custom field not found");
  return NextResponse.json({ data: customFieldJson(field) });
}
