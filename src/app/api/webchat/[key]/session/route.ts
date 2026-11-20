import { clientIp, rateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { isHexColor } from "@/lib/brand";
import { findVisitor, isVisitorToken, newVisitorToken, resolveWebchat, visitorMessages } from "@/lib/webchat";

/** Start or resume a visitor's chat. Body: { token?: string } */
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  if (!(await rateLimit(`webchat-session:${clientIp(request.headers)}`, 30, 60))) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { key } = await params;
  const target = await resolveWebchat(key);
  if (!target) return NextResponse.json({ error: "Chat not found" }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  // Returning visitors resume their chat. New visitors get a token now; their
  // contact is only created when they send a first message.
  const visitor = await findVisitor(target, body.token);
  const token = visitor && isVisitorToken(body.token) ? body.token : newVisitorToken();

  const ws = target.workspace.brandColor;
  const wl = target.whitelabel.colors.primary;
  return NextResponse.json({
    token,
    config: {
      title: target.workspace.name,
      greeting: String(target.channel.config.greeting ?? ""),
      color: isHexColor(ws) ? ws : isHexColor(wl) ? wl : "#1e3a8a",
    },
    messages: visitor ? await visitorMessages(visitor.conversation.id) : [],
  });
}
