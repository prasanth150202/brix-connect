import { NextResponse, type NextRequest } from "next/server";
import { verifyState } from "@/lib/meta-oauth";

/**
 * Step 2 of "Connect with Facebook": Meta sends the browser back here with a one-time code.
 * This URL is on PUBLIC_BASE_URL, which can be a different host from the white-label domain the user is
 * signed in on, so nothing is connected here: the browser is passed on to that domain, where the session
 * can be checked (see ../finish).
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const state = verifyState(q.get("state"));
  if (!state) {
    return new Response("This login link is invalid or has expired. Go back to Channels and try Connect with Facebook again.", { status: 400 });
  }
  const next = new URL("/api/meta/oauth/finish", state.ret);
  for (const k of ["state", "code", "error", "error_description"]) {
    const v = q.get(k);
    if (v) next.searchParams.set(k, v);
  }
  return NextResponse.redirect(next);
}
