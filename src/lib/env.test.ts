import assert from "node:assert/strict";
import { test } from "node:test";
import { authSecret, publicBaseUrl } from "./env";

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
