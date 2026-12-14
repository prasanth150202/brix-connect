import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { isPrivateAddress } from "./ip-guard";

export class PrivateAddressError extends Error {
  constructor(host: string) {
    super(`Webhook host ${host} resolves to a private network address`);
  }
}

/**
 * A DNS lookup that refuses private addresses. The connection is made to the address this
 * lookup returns, so the address that was checked is the address that is used. Checking in a
 * separate lookup before fetch() leaves a window for DNS rebinding.
 */
function guardedLookup(allowPrivate: boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { all: true, family: options.family })
      .then((addrs) => {
        if (addrs.length === 0) throw new Error(`No address found for ${hostname}`);
        if (!allowPrivate && addrs.some((a) => isPrivateAddress(a.address))) throw new PrivateAddressError(hostname);
        if (options.all) callback(null, addrs);
        else callback(null, addrs[0].address, addrs[0].family);
      })
      .catch((e) => callback(e, "", 4));
  };
}

/**
 * POSTs a body over https (http only when the caller allows private addresses, i.e. development) without following redirects and returns the status code.
 * IP-literal hosts never reach the lookup, so callers must still screen those first.
 */
export function safePost(
  url: URL,
  headers: Record<string, string>,
  body: string,
  opts: { timeoutMs: number; allowPrivate: boolean },
): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = url.protocol === "http:" ? httpRequest : httpsRequest;
    const req = request(
      url,
      { method: "POST", headers: { ...headers, "content-length": String(Buffer.byteLength(body)) }, lookup: guardedLookup(opts.allowPrivate), timeout: opts.timeoutMs },
      (res) => {
        res.resume(); // we only need the status; drain so the socket is released
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Webhook request timed out")));
    req.on("error", reject);
    req.end(body);
  });
}
