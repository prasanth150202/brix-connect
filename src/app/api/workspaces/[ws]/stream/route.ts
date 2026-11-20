import { requireWorkspace } from "@/lib/auth";
import { sseResponse } from "@/lib/realtime";

/** Live inbox events for a workspace member. */
export async function GET(request: Request, { params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireWorkspace(ws);
  return sseResponse(request, workspace.id);
}
