/** Platform's public https URL (PUBLIC_BASE_URL) without a trailing slash, or null if unset. */
export function publicBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.PUBLIC_BASE_URL?.replace(/\/$/, "") || null;
}

/** The signing secret for login codes and booking links. Throws if missing or too short. */
export function authSecret(env: NodeJS.ProcessEnv = process.env): string {
  const s = env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (32+ chars)");
  return s;
}

/**
 * Fail fast in production when required configuration is missing or unsafe,
 * instead of failing later on the first login or webhook.
 */
export function checkProductionEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const need = (name: string, ok: (v: string) => boolean, why: string) => {
    const v = env[name];
    if (!v || !ok(v)) problems.push(`${name}: ${why}`);
  };
  need("DATABASE_URL", (v) => /^postgres(ql)?:\/\//.test(v), "a postgres:// connection string");
  need("AUTH_SECRET", (v) => v.length >= 32, "at least 32 random characters");
  need("ENCRYPTION_KEY", (v) => Buffer.from(v, "base64url").length === 32, "32 random bytes, base64url-encoded");
  need("PUBLIC_BASE_URL", (v) => /^https:\/\/[^/]+$/.test(v.replace(/\/$/, "")), "the platform's https URL, e.g. https://app.example.com");
  need("SMTP_HOST", (v) => v.length > 0, "an SMTP server for login codes");
  need("SMTP_FROM", (v) => v.includes("@"), "the From address for emails");
  if (env.DEFAULT_WHITELABEL_SLUG) problems.push("DEFAULT_WHITELABEL_SLUG: development only; remove it in production");
  // Meta is optional (Telegram and webchat work without it), but both values go together.
  if (!!env.META_APP_SECRET !== !!env.META_VERIFY_TOKEN) problems.push("META_APP_SECRET and META_VERIFY_TOKEN must be set together");
  // "Connect with Facebook" needs the app id next to the secret. A configuration id alone is meaningless.
  if (env.META_APP_ID && !env.META_APP_SECRET) problems.push("META_APP_ID needs META_APP_SECRET and META_VERIFY_TOKEN set too");
  if (env.META_APP_ID && !/^[0-9]{5,30}$/.test(env.META_APP_ID)) problems.push("META_APP_ID: the numeric App ID from the Meta dashboard");
  if (env.META_LOGIN_CONFIG_ID && !env.META_APP_ID) problems.push("META_LOGIN_CONFIG_ID needs META_APP_ID");
  return problems;
}

/** Production startup gate: print every problem and stop the process. Node runtime only. */
export function assertProductionEnv() {
  const problems = checkProductionEnv();
  if (problems.length) {
    console.error(`[startup] Configuration problems:\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }
}
