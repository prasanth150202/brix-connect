import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateAddressError, safePost } from "./safe-post";

test("refuses a hostname that resolves to a loopback address", async () => {
  await assert.rejects(
    safePost(new URL("https://localhost:9/"), {}, "{}", { timeoutMs: 2000, allowPrivate: false }),
    PrivateAddressError,
  );
});

test("lets the connection proceed when private addresses are allowed (dev)", async () => {
  await assert.rejects(
    safePost(new URL("https://localhost:9/"), {}, "{}", { timeoutMs: 2000, allowPrivate: true }),
    (e: Error) => !(e instanceof PrivateAddressError), // nothing listens on port 9, but it was not blocked by the guard
  );
});
