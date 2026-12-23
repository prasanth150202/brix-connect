import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for secrets at rest (channel access tokens, bot tokens).
 * Format: "v1.<iv>.<tag>.<ciphertext>" (base64url parts).
 */
function key(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;
  const buf = raw ? Buffer.from(raw, "base64url") : Buffer.alloc(0);
  if (buf.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64url-encoded");
  return buf;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(sealed: string): string {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unrecognized secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** A stable, unguessable value for `purpose`, for secrets we can recompute instead of storing. */
export function derivedKey(purpose: string): string {
  return createHmac("sha256", key()).update(purpose).digest("base64url");
}

export function encryptAll(secrets: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, encrypt(v)]));
}

export function secretOf(channel: { secrets: Record<string, string> }, name: string): string {
  const sealed = channel.secrets[name];
  if (!sealed) throw new Error(`Channel is missing its ${name}`);
  return decrypt(sealed);
}
