import assert from "node:assert/strict";
import { test } from "node:test";
import { isPrivateAddress } from "./ip-guard";

// Hosts as assertDeliverableUrl sees them: URL.hostname with the brackets stripped.
const host = (url: string) => new URL(url).hostname.replace(/^\[|\]$/g, "");

test("blocks private and loopback IPv4 and IPv6", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test("blocks IPv4-mapped IPv6 in the form URL normalises to", () => {
  for (const url of ["https://[::ffff:127.0.0.1]/", "https://[::ffff:169.254.169.254]/", "https://[::ffff:10.0.0.5]/", "https://[::ffff:192.168.1.1]/"]) {
    assert.equal(isPrivateAddress(host(url)), true, url);
  }
});

test("blocks other spellings of the same addresses", () => {
  for (const ip of ["0:0:0:0:0:ffff:7f00:1", "::ffff:7f00:1", "::ffff:127.0.0.1", "64:ff9b::7f00:1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test("allows public addresses", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:808:808"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});
