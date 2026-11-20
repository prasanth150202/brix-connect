import { clientIp, rateLimit } from "@/lib/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isWorkspaceTeam } from "@/lib/auth";
import { addTag } from "@/lib/contacts";
import { handleInbound, TESTER_TAG } from "@/lib/engine";
import { createVisitor, findVisitor, inboundCount, isVisitorToken, resolveWebchat, visitorMessages } from "@/lib/webchat";

const MAX_PER_MINUTE = 20;

/** Messages newer than ?after=<id>. Requires ?token=. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const target = await resolveWebchat(key);
  if (!target) return NextResponse.json({ error: "Chat not found" }, { status: 404 });
  const visitor = await findVisitor(target, request.nextUrl.searchParams.get("token"));
  if (!visitor) return NextResponse.json({ error: "Unknown visitor" }, { status: 401 });
  const after = Number(request.nextUrl.searchParams.get("after") ?? 0) || 0;
  return NextResponse.json({ messages: await visitorMessages(visitor.conversation.id, after) });
}

const bodySchema = z.union([
  z.object({ token: z.string(), text: z.string().trim().min(1).max(2000), ref: z.string().regex(/^[A-Za-z0-9]{6,16}$/).optional() }),
  z.object({ token: z.string(), buttonId: z.string().min(1).max(64), title: z.string().trim().min(1).max(20) }),
]);

/** Visitor sends a message or taps a button. */
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  if (!(await rateLimit(`webchat-msg:${clientIp(request.headers)}`, 60, 60))) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { key } = await params;
  const target = await resolveWebchat(key);
  if (!target) return NextResponse.json({ error: "Chat not found" }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid message" }, { status: 400 });
  if (!isVisitorToken(parsed.data.token)) return NextResponse.json({ error: "Unknown visitor" }, { status: 401 });
  let visitor = await findVisitor(target, parsed.data.token);
  if (!visitor) {
    visitor = await createVisitor(target, parsed.data.token);
    if (!visitor) return NextResponse.json({ error: "Could not start chat" }, { status: 500 });
    // Team members testing via the preview count as testers (bot replies in development mode).
    // The session cookie is only sent when the chat runs on our own domain.
    if (await isWorkspaceTeam(target.workspace.id)) await addTag(visitor.contact, TESTER_TAG);
  }

  if ((await inboundCount(visitor.conversation.id, 60_000)) >= MAX_PER_MINUTE) {
    return NextResponse.json({ error: "Slow down a little" }, { status: 429 });
  }
  const isNewContact = (await inboundCount(visitor.conversation.id)) === 0;

  await handleInbound({
    workspace: target.workspace,
    contact: visitor.contact,
    conversation: visitor.conversation,
    isNewContact,
    ref: "ref" in parsed.data ? parsed.data.ref : undefined,
    input:
      "text" in parsed.data
        ? { kind: "text", text: parsed.data.text }
        : { kind: "button", buttonId: parsed.data.buttonId, title: parsed.data.title },
  });
  return NextResponse.json({ ok: true });
}
