import assert from "node:assert/strict";
import { test } from "node:test";
import { authSecret, checkProductionEnv, publicBaseUrl } from "./env";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

test("publicBaseUrl trims the trailing slash and treats empty as unset", () => {
  assert.equal(publicBaseUrl(env({ PUBLIC_BASE_URL: "https://app.example.com/" })), "https://app.example.com");
  assert.equal(publicBaseUrl(env({ PUBLIC_BASE_URL: "https://app.example.com" })), "https://app.example.com");
  assert.equal(publicBaseUrl(env({ PUBLIC_BASE_URL: "" })), null);
  assert.equal(publicBaseUrl(env({})), null);
});

test("authSecret rejects a missing or short secret", () => {
  assert.throws(() => authSecret(env({})), /AUTH_SECRET/);
  assert.throws(() => authSecret(env({ AUTH_SECRET: "short" })), /AUTH_SECRET/);
  assert.equal(authSecret(env({ AUTH_SECRET: "x".repeat(32) })), "x".repeat(32));
});

test("Connect with Facebook settings must be complete and consistent", () => {
  const ok = {
    DATABASE_URL: "postgres://u:p@h/db",
    AUTH_SECRET: "a".repeat(40),
    ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64url"),
    PUBLIC_BASE_URL: "https://app.example.com",
    SMTP_HOST: "smtp.example.com",
    SMTP_FROM: "no-reply@example.com",
    META_APP_SECRET: "s",
    META_VERIFY_TOKEN: "t",
  };
  assert.deepEqual(checkProductionEnv(env({ ...ok, META_APP_ID: "1925356022167665", META_LOGIN_CONFIG_ID: "555" })), []);
  assert.match(checkProductionEnv(env({ ...ok, META_APP_ID: "not-a-number" })).join(), /META_APP_ID/);
  assert.match(checkProductionEnv(env({ ...ok, META_LOGIN_CONFIG_ID: "555" })).join(), /META_LOGIN_CONFIG_ID/);
  const { META_APP_SECRET: _s, META_VERIFY_TOKEN: _t, ...noMeta } = ok;
  assert.match(checkProductionEnv(env({ ...noMeta, META_APP_ID: "1925356022167665" })).join(), /META_APP_ID/);
});
