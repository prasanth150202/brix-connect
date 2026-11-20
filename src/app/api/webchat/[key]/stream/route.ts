import { NextResponse, type NextRequest } from "next/server";
import { sseResponse } from "@/lib/realtime";
import { findVisitor, resolveWebchat } from "@/lib/webchat";

/** Live updates for one visitor's conversation. Requires ?token=. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const target = await resolveWebchat(key);
  if (!target) return NextResponse.json({ error: "Chat not found" }, { status: 404 });
  const visitor = await findVisitor(target, request.nextUrl.searchParams.get("token"));
  if (!visitor) return NextResponse.json({ error: "Unknown visitor" }, { status: 401 });

  const conversationId = visitor.conversation.id;
  return sseResponse(request, target.workspace.id, (e) => e.type === "message" && e.conversationId === conversationId);
}
