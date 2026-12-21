import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAuthorizeUrl, META_LOGIN_SCOPES, metaLoginConfigured, oauthRedirectUri, signState, verifyState } from "./meta-oauth";

const secret = "s".repeat(40);
const input = { ws: 7, uid: 3, ret: "https://app.example.com" };

test("a signed state verifies and returns what was put in", () => {
  const state = verifyState(signState(input, { secret, now: 1_000 }), { secret, now: 2_000 });
  assert.equal(state?.ws, 7);
  assert.equal(state?.uid, 3);
  assert.equal(state?.ret, "https://app.example.com");
});

test("a state is rejected when expired, tampered with, signed with another secret, or malformed", () => {
  const token = signState(input, { secret, now: 0 });
  assert.equal(verifyState(token, { secret, now: 11 * 60 * 1000 }), null); // past the 10 minutes
  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), ws: 99 })).toString("base64url");
  assert.equal(verifyState(`${forged}.${mac}`, { secret, now: 1 }), null);
  assert.equal(verifyState(token, { secret: "x".repeat(40), now: 1 }), null);
  assert.equal(verifyState("garbage", { secret }), null);
  assert.equal(verifyState(`${token}.extra`, { secret, now: 1 }), null);
  assert.equal(verifyState(null, { secret }), null);
});

test("every state is unique", () => {
  assert.notEqual(signState(input, { secret }), signState(input, { secret }));
});

test("the login URL carries the app, redirect, state and the permission list", () => {
  const u = new URL(buildAuthorizeUrl({ appId: "123", redirectUri: oauthRedirectUri("https://app.example.com/"), state: "st", version: "v23.0" }));
  assert.equal(u.origin + u.pathname, "https://www.facebook.com/v23.0/dialog/oauth");
  assert.equal(u.searchParams.get("client_id"), "123");
  assert.equal(u.searchParams.get("redirect_uri"), "https://app.example.com/api/meta/oauth/callback");
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("scope"), META_LOGIN_SCOPES.join(","));
  assert.equal(u.searchParams.get("config_id"), null);
});

test("a Login for Business configuration replaces the scope list", () => {
  const u = new URL(buildAuthorizeUrl({ appId: "123", redirectUri: "https://x/cb", state: "st", configId: "555" }));
  assert.equal(u.searchParams.get("config_id"), "555");
  assert.equal(u.searchParams.get("scope"), null);
});

test("Connect with Facebook needs both the app id and the app secret", () => {
  const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
  assert.equal(metaLoginConfigured(env({ META_APP_ID: "1", META_APP_SECRET: "s" })), true);
  assert.equal(metaLoginConfigured(env({ META_APP_ID: "1" })), false);
  assert.equal(metaLoginConfigured(env({ META_APP_SECRET: "s" })), false);
});
