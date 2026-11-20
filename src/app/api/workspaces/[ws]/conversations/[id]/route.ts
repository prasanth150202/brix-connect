import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/auth";
import { conversationDetail } from "@/lib/inbox";

export async function GET(request: NextRequest, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace } = await requireWorkspace(ws);
  const before = Number(request.nextUrl.searchParams.get("before")) || undefined;
  const detail = await conversationDetail(workspace.id, Number(id) || 0, before);
  if (!detail) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(detail);
}
