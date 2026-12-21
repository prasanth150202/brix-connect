import { NextResponse, type NextRequest } from "next/server";
import { canManage, requireWorkspace } from "@/lib/auth";
import { publicBaseUrl } from "@/lib/env";
import { buildAuthorizeUrl, metaLoginConfigured, oauthRedirectUri, signState } from "@/lib/meta-oauth";
import { requestOrigin } from "@/lib/tenant";

/** Step 1 of "Connect with Facebook": send a signed-in workspace manager to Meta's login dialog. */
export async function GET(request: NextRequest) {
  const { workspace, role, session } = await requireWorkspace(request.nextUrl.searchParams.get("ws") ?? "");
  const origin = await requestOrigin();
  const back = (error: string) =>
    NextResponse.redirect(`${origin}/app/${workspace.id}/channels?${new URLSearchParams({ meta_error: error })}`);

  if (!canManage(role)) return back("Only owners and admins can connect channels.");
  const base = publicBaseUrl();
  if (!metaLoginConfigured() || !base) return back("Connect with Facebook isn't set up on this platform yet (META_APP_ID and PUBLIC_BASE_URL).");

  const state = signState({ ws: workspace.id, uid: session.user.id, ret: origin });
  const url = buildAuthorizeUrl({
    appId: process.env.META_APP_ID!,
    redirectUri: oauthRedirectUri(base),
    state,
    configId: process.env.META_LOGIN_CONFIG_ID || undefined,
    version: process.env.META_GRAPH_VERSION,
  });
  return NextResponse.redirect(url);
}
