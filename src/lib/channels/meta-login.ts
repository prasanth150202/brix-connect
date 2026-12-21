import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, hasAdminPermission } from "@/lib/auth";
import { callJson, graphUrl } from "./http";
import { upsertChannel } from "./connect";
import { verifyInstagram, verifyMessengerPage } from "./meta";

/* ---------------- Connect with Facebook (OAuth) ---------------- */

type Fail = { ok: false; error: string };

/** Exchange the one-time code from the login dialog for a long-lived user token. */
export async function exchangeCodeForUserToken(code: string, redirectUri: string): Promise<{ ok: true; token: string } | Fail> {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  if (!appId || !appSecret) return { ok: false, error: "The platform's Meta app is not configured (META_APP_ID / META_APP_SECRET)." };

  const short = await callJson<{ access_token?: string }>(
    graphUrl(`oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`),
  );
  if (!short.ok) return { ok: false, error: short.error };
  if (!short.data.access_token) return { ok: false, error: "Meta did not return an access token." };

  // Page tokens taken from a long-lived user token do not expire; from a short one they last about an hour.
  const long = await callJson<{ access_token?: string }>(
    graphUrl(
      `oauth/access_token?${new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: short.data.access_token,
      })}`,
    ),
  );
  if (!long.ok) return { ok: false, error: long.error };
  return { ok: true, token: long.data.access_token ?? short.data.access_token };
}

export type GrantedPage = { id: string; name: string; accessToken: string; instagramId: string | null };

type AccountsResponse = {
  data?: { id?: string; name?: string; access_token?: string; instagram_business_account?: { id?: string } }[];
};

/** The Pages the person granted in the login dialog, with their page tokens. */
export async function listGrantedPages(userToken: string): Promise<{ ok: true; pages: GrantedPage[] } | Fail> {
  const r = await callJson<AccountsResponse>(graphUrl("me/accounts?fields=id,name,access_token,instagram_business_account{id}&limit=100"), {
    token: userToken,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, pages: parseGrantedPages(r.data) };
}

export function parseGrantedPages(body: AccountsResponse): GrantedPage[] {
  return (body.data ?? []).flatMap((p) =>
    p.id && p.access_token ? [{ id: p.id, name: p.name ?? p.id, accessToken: p.access_token, instagramId: p.instagram_business_account?.id ?? null }] : [],
  );
}

type Connected = { ok: true; label: string } | Fail;

export async function connectMessengerPage(workspaceId: number, pageId: string, pageAccessToken: string): Promise<Connected> {
  const check = await verifyMessengerPage(pageId, pageAccessToken);
  if (!check.ok) return { ok: false, error: check.error };
  const label = check.data.pageName || pageId;
  const r = await upsertChannel({
    workspaceId,
    type: "messenger",
    externalId: pageId,
    name: label,
    config: { pageName: check.data.pageName },
    secrets: { pageAccessToken },
  });
  return r.ok ? { ok: true, label } : r;
}

export async function connectInstagramAccount(workspaceId: number, pageId: string, pageAccessToken: string): Promise<Connected> {
  const check = await verifyInstagram(pageId, pageAccessToken);
  if (!check.ok) return { ok: false, error: check.error };
  const label = check.data.username ? `@${check.data.username}` : check.data.igId;
  const r = await upsertChannel({
    workspaceId,
    type: "instagram",
    externalId: check.data.igId,
    name: label,
    config: { pageId, username: check.data.username },
    secrets: { pageAccessToken },
  });
  return r.ok ? { ok: true, label } : r;
}

export type ConnectSummary = { connected: string[]; failed: string[] };

/** Connect every granted Page as Messenger, and its Instagram account when it has one. */
export async function connectGrantedPages(workspaceId: number, pages: GrantedPage[]): Promise<ConnectSummary> {
  const out: ConnectSummary = { connected: [], failed: [] };
  for (const p of pages) {
    const m = await connectMessengerPage(workspaceId, p.id, p.accessToken);
    if (m.ok) out.connected.push(`${m.label} (Messenger)`);
    else out.failed.push(`${p.name} (Messenger): ${m.error}`);
    if (p.instagramId) {
      const ig = await connectInstagramAccount(workspaceId, p.id, p.accessToken);
      if (ig.ok) out.connected.push(`${ig.label} (Instagram)`);
      else out.failed.push(`${p.name} (Instagram): ${ig.error}`);
    }
  }
  return out;
}

/**
 * Re-check, with no session cookie, that the user who started the flow may still manage the
 * workspace. The callback can land on a different host than the one the user is signed in on.
 */
export async function userMayConnect(userId: number, workspaceId: number): Promise<boolean> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!user || user.blocked) return false;
  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.id, workspaceId), eq(schema.workspaces.whitelabelId, user.whitelabelId), isNull(schema.workspaces.deletedAt)))
    .limit(1);
  if (!ws) return false;
  const [member] = await db
    .select({ role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .where(and(eq(schema.workspaceMembers.workspaceId, workspaceId), eq(schema.workspaceMembers.userId, userId)))
    .limit(1);
  if (member) return canManage(member.role);
  const [admin] = await db
    .select()
    .from(schema.whitelabelAdmins)
    .where(and(eq(schema.whitelabelAdmins.userId, userId), eq(schema.whitelabelAdmins.whitelabelId, user.whitelabelId)))
    .limit(1);
  return hasAdminPermission(admin ?? null, "workspaces");
}
