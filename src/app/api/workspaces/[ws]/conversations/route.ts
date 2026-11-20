import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/auth";
import { listConversations, type InboxFilter } from "@/lib/inbox";

const FILTERS: InboxFilter[] = ["open", "mine", "human", "archived"];

export async function GET(request: NextRequest, { params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, session } = await requireWorkspace(ws);
  const f = request.nextUrl.searchParams.get("filter") as InboxFilter;
  const filter = FILTERS.includes(f) ? f : "open";
  return NextResponse.json({ conversations: await listConversations(workspace.id, filter, session.user.id) });
}
