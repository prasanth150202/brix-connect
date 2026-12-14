import { BlockList, isIP } from "node:net";

/**
 * Addresses a webhook must never be delivered to. A BlockList compares parsed addresses,
 * so every spelling of one address is caught: it also matches IPv4-mapped IPv6 such as
 * `::ffff:7f00:1`, which is how `new URL("https://[::ffff:127.0.0.1]/").hostname` arrives.
 */
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3], // multicast and reserved: 224.0.0.0 - 255.255.255.255
] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["64:ff9b::", 96], // NAT64: embeds an IPv4 address that may be private
] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv6");
}

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true; // not an address we can reason about: refuse
  return PRIVATE.check(ip, family === 6 ? "ipv6" : "ipv4");
}
