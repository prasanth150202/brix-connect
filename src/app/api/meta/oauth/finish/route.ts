import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canManage, requireWorkspace } from "@/lib/auth";
import { connectGrantedPages, exchangeCodeForUserToken, listGrantedPages } from "@/lib/channels/meta-login";
import { publicBaseUrl } from "@/lib/env";
import { oauthRedirectUri, verifyState } from "@/lib/meta-oauth";

const short = (s: string) => (s.length > 400 ? `${s.slice(0, 399)}…` : s);

/**
 * Step 3 of "Connect with Facebook", on the domain the user is signed in on. The browser must belong to
 * the person who started: otherwise someone could send their own login link to a Page owner and have
 * that owner's Pages connected to the sender's account.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const state = verifyState(q.get("state"));
  if (!state) {
    return new Response("This login link is invalid or has expired. Go back to Channels and try Connect with Facebook again.", { status: 400 });
  }
  const { workspace, role, session } = await requireWorkspace(String(state.ws));
  const back = (params: Record<string, string>) =>
    NextResponse.redirect(`${state.ret}/app/${workspace.id}/channels?${new URLSearchParams(params)}`);

  if (session.user.id !== state.uid) return back({ meta_error: "This Facebook login was started by someone else. Start it again from your own account." });
  if (!canManage(role)) return back({ meta_error: "You no longer have permission to connect channels here." });
  if (q.get("error")) return back({ meta_error: short(q.get("error_description") || "Facebook login was cancelled.") });
  const code = q.get("code");
  if (!code) return back({ meta_error: "Facebook did not send a login code." });

  const base = publicBaseUrl();
  if (!base) return back({ meta_error: "PUBLIC_BASE_URL is not configured on the server." });

  const token = await exchangeCodeForUserToken(code, oauthRedirectUri(base));
  if (!token.ok) return back({ meta_error: short(`Facebook login failed: ${token.error}`) });
  const pages = await listGrantedPages(token.token);
  if (!pages.ok) return back({ meta_error: short(`Couldn't list your Pages: ${pages.error}`) });
  if (!pages.pages.length) {
    return back({ meta_error: "No Facebook Pages were shared. Run Connect with Facebook again and choose at least one Page." });
  }

  const summary = await connectGrantedPages(workspace.id, pages.pages);
  revalidatePath(`/app/${workspace.id}/channels`);
  const params: Record<string, string> = {};
  if (summary.connected.length) params.meta_ok = short(summary.connected.join(", "));
  if (summary.failed.length) params.meta_error = short(summary.failed.join("; "));
  return back(params);
}
