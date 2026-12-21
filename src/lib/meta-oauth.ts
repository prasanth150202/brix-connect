import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { authSecret } from "./env";

/**
 * "Connect with Facebook": the OAuth state token and the login dialog URL.
 *
 * The state travels through Meta and back. It is signed (HMAC-SHA256 with AUTH_SECRET) and carries
 * everything the callback needs, because the callback lands on PUBLIC_BASE_URL, which may be a
 * different host from the white-label domain the user is working on, so no cookie can be relied on.
 */

/** Permissions requested when no Facebook Login for Business configuration is set. */
export const META_LOGIN_SCOPES = [
  "pages_show_list",
  "pages_messaging",
  "pages_manage_metadata",
  "pages_read_engagement",
  "pages_manage_engagement",
  "pages_read_user_content",
  "instagram_basic",
  "instagram_manage_messages",
  "instagram_manage_comments",
  "business_management",
] as const;

export type OAuthState = {
  /** Workspace the new channels go to. */
  ws: number;
  /** User who started the flow. */
  uid: number;
  /** Origin the user was on, so the callback can send them back there. */
  ret: string;
  /** Random, so every state is unique. */
  n: string;
  /** Expiry, epoch milliseconds. */
  exp: number;
};

const STATE_TTL_MS = 10 * 60 * 1000;

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("base64url");

export function signState(input: { ws: number; uid: number; ret: string }, opts: { now?: number; secret?: string } = {}): string {
  const state: OAuthState = { ...input, n: randomBytes(12).toString("base64url"), exp: (opts.now ?? Date.now()) + STATE_TTL_MS };
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${sign(body, opts.secret ?? authSecret())}`;
}

/** The state if it is genuine and unexpired, otherwise null. */
export function verifyState(token: string | null | undefined, opts: { now?: number; secret?: string } = {}): OAuthState | null {
  if (!token) return null;
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(body, opts.secret ?? authSecret()));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<OAuthState>;
    if (!Number.isSafeInteger(s.ws) || !Number.isSafeInteger(s.uid) || typeof s.ret !== "string" || typeof s.n !== "string") return null;
    if (typeof s.exp !== "number" || s.exp < (opts.now ?? Date.now())) return null;
    return s as OAuthState;
  } catch {
    return null;
  }
}

/** Where Meta sends the browser back after consent. Must be listed under Valid OAuth Redirect URIs. */
export const oauthRedirectUri = (base: string) => `${base.replace(/\/$/, "")}/api/meta/oauth/callback`;

/** The Facebook Login dialog. With a Login for Business configuration, that configuration decides the permissions. */
export function buildAuthorizeUrl(opts: {
  appId: string;
  redirectUri: string;
  state: string;
  configId?: string;
  version?: string;
}): string {
  const u = new URL(`https://www.facebook.com/${opts.version || "v23.0"}/dialog/oauth`);
  u.searchParams.set("client_id", opts.appId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("state", opts.state);
  u.searchParams.set("response_type", "code");
  if (opts.configId) u.searchParams.set("config_id", opts.configId);
  else u.searchParams.set("scope", META_LOGIN_SCOPES.join(","));
  return u.toString();
}

/** Both the app id and the app secret are needed to run the flow. */
export function metaLoginConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.META_APP_ID && !!env.META_APP_SECRET;
}
