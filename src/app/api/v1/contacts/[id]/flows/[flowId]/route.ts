import { NextResponse } from "next/server";
import { apiAuth, apiError, loadContact } from "@/lib/api";
import { startFlowById } from "@/lib/engine";
import { conversationFor } from "@/lib/messages";

/** POST /api/v1/contacts/:id/flows/:flowId — start a published flow for a contact. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; flowId: string }> }) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const { id, flowId } = await params;
  const contact = await loadContact(auth.workspace.id, id);
  if (!contact) return apiError(404, "Contact not found");
  const conversation = await conversationFor(contact);
  if (conversation.mode === "human") return apiError(409, "A human agent is handling this chat");
  const ok = await startFlowById({ workspace: auth.workspace, contact, conversation, flowId: Number(flowId) || 0 });
  if (!ok) return apiError(404, "Flow not found, not published, or the subscription is inactive");
  return NextResponse.json({ data: { started: true } }, { status: 202 });
}
