import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { deepLink } from "@/lib/entry-points";

/** Tracked short link: count the click, then open the chat on the right channel. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6,16}$/.test(code)) return new Response("Not found", { status: 404 });
  const [row] = await db
    .select({ ep: schema.entryPoints, channel: schema.channels })
    .from(schema.entryPoints)
    .innerJoin(schema.channels, eq(schema.entryPoints.channelId, schema.channels.id))
    .where(eq(schema.entryPoints.code, code));
  if (!row || !row.channel.active) return new Response("This link is no longer active.", { status: 404 });

  const target = deepLink(row.ep, row.channel, request.nextUrl.origin);
  if (!target) return new Response("This link isn't set up correctly.", { status: 404 });
  await db
    .update(schema.entryPoints)
    .set({ clicks: sql`${schema.entryPoints.clicks} + 1` })
    .where(eq(schema.entryPoints.id, row.ep.id));
  return NextResponse.redirect(target, { status: 302 });
}
