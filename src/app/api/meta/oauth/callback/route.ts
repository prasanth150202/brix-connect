import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { connectGrantedPages, exchangeCodeForUserToken, listGrantedPages, userMayConnect } from "@/lib/channels/meta-login";
import { publicBaseUrl } from "@/lib/env";
import { oauthRedirectUri, verifyState } from "@/lib/meta-oauth";

const short = (s: string) => (s.length > 400 ? `${s.slice(0, 399)}…` : s);

/**
 * Step 2 of "Connect with Facebook": Meta sends the browser back here with a one-time code.
 * Nothing here relies on a session cookie: this URL is on PUBLIC_BASE_URL, which can be a different
 * host from the white-label domain the user is working on. The signed state says who started it.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const state = verifyState(q.get("state"));
  if (!state) {
    return new Response("This login link is invalid or has expired. Go back to Channels and try Connect with Facebook again.", { status: 400 });
  }
  const channelsPage = `${state.ret}/app/${state.ws}/channels`;
  const back = (params: Record<string, string>) => NextResponse.redirect(`${channelsPage}?${new URLSearchParams(params)}`);

  if (q.get("error")) return back({ meta_error: short(q.get("error_description") || "Facebook login was cancelled.") });
  const code = q.get("code");
  if (!code) return back({ meta_error: "Facebook did not send a login code." });
  if (!(await userMayConnect(state.uid, state.ws))) return back({ meta_error: "You no longer have permission to connect channels here." });

  const base = publicBaseUrl();
  if (!base) return back({ meta_error: "PUBLIC_BASE_URL is not configured on the server." });

  const token = await exchangeCodeForUserToken(code, oauthRedirectUri(base));
  if (!token.ok) return back({ meta_error: short(`Facebook login failed: ${token.error}`) });
  const pages = await listGrantedPages(token.token);
  if (!pages.ok) return back({ meta_error: short(`Couldn't list your Pages: ${pages.error}`) });
  if (!pages.pages.length) {
    return back({ meta_error: "No Facebook Pages were shared. Run Connect with Facebook again and choose at least one Page." });
  }

  const summary = await connectGrantedPages(state.ws, pages.pages);
  revalidatePath(`/app/${state.ws}/channels`);
  const params: Record<string, string> = {};
  if (summary.connected.length) params.meta_ok = short(summary.connected.join(", "));
  if (summary.failed.length) params.meta_error = short(summary.failed.join("; "));
  return back(params);
}
