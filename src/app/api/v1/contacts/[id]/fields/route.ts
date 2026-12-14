import { NextResponse } from "next/server";
import { apiAuth, apiError, loadContact } from "@/lib/api";

/** GET /api/v1/contacts/:id/fields — the contact's custom field values as { name: value }. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const contact = await loadContact(auth.workspace.id, (await params).id);
  if (!contact) return apiError(404, "Contact not found");
  return NextResponse.json({ data: contact.fields });
}
