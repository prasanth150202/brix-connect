/**
 * Set (or reset) a user's password. Passwords can only be set from here, never through the login form.
 *
 *   NEW_PASSWORD='...' node scripts/set-password.mjs --domain app.example.com --email owner@example.com
 *
 * The password comes from the environment so it never appears in the shell history or process list.
 * The user must already exist. Uses the same scrypt format as src/lib/password.ts.
 */
import { randomBytes, scrypt } from "node:crypto";
import { parseArgs } from "node:util";
import postgres from "postgres";

const { values: a } = parseArgs({ options: { domain: { type: "string" }, email: { type: "string" } } });
const fail = (m) => {
  console.error(`Error: ${m}`);
  process.exit(1);
};
const host = (a.domain ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const email = (a.email ?? "").trim().toLowerCase();
const password = process.env.NEW_PASSWORD ?? "";
if (!host) fail("--domain is required");
if (!email) fail("--email is required");
if (password.length < 10 || password.length > 128) fail("NEW_PASSWORD must be set in the environment (10 to 128 characters)");
if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set");

export function hashPassword(pw) {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(pw.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(["scrypt", 16384, 8, 1, salt.toString("base64url"), key.toString("base64url")].join("$")),
    ),
  );
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  const [d] = await sql`select whitelabel_id from domains where host = ${host}`;
  if (!d) fail(`no white-label has the domain ${host}`);
  const hash = await hashPassword(password);
  const rows = await sql`update users set password_hash = ${hash} where whitelabel_id = ${d.whitelabel_id} and email = ${email} returning id`;
  if (rows.length === 0) fail(`no user ${email} on ${host}`);
  console.log(`Password set for ${email} on ${host}.`);
} catch (e) {
  fail(e.message);
} finally {
  await sql.end();
}
