import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiAuth, apiError, loadContact, parseId } from "@/lib/api";
import { removeTag } from "@/lib/contacts";

/** DELETE /api/v1/contacts/:id/tags/:tagId — detach a tag from the contact (the tag itself stays). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; tagId: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const { id, tagId } = await params;
  const contact = await loadContact(auth.workspace.id, id);
  if (!contact) return apiError(404, "Contact not found");
  const tid = parseId(tagId);
  if (tid !== null) {
    const [tag] = await db.select().from(schema.tags).where(and(eq(schema.tags.id, tid), eq(schema.tags.workspaceId, auth.workspace.id)));
    if (tag) await removeTag(contact, tag.name);
  }
  return new Response(null, { status: 204 });
}
