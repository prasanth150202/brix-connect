/**
 * Onboard a reseller (white-label): brand, domain and first super admin.
 *
 *   node scripts/create-whitelabel.mjs --slug acme --name "Acme Bots" \
 *     --domain app.acmebots.com --admin-email owner@acmebots.com [--color "#1e3a8a"] [--unverified]
 *
 * Set the admin's password with ADMIN_PASSWORD='...' in the environment (10 to 128 characters; never
 * on the command line). Without it the admin has no password and can't log in until you run
 * scripts/set-password.mjs.
 *
 * The domain is marked verified (you, the platform owner, vouch for it) unless
 * --unverified is given, in which case the reseller verifies it via DNS in Settings.
 * The admin logs in at https://<domain>/login with a one-time code.
 */
import { randomBytes, scrypt } from "node:crypto";
import { parseArgs } from "node:util";
import postgres from "postgres";

const { values: a } = parseArgs({
  options: {
    slug: { type: "string" },
    name: { type: "string" },
    domain: { type: "string" },
    "admin-email": { type: "string" },
    color: { type: "string", default: "#1e3a8a" },
    unverified: { type: "boolean", default: false },
  },
});
const fail = (m) => {
  console.error(`Error: ${m}`);
  process.exit(1);
};
if (!a.slug || !/^[a-z0-9-]{2,40}$/.test(a.slug)) fail("--slug is required (lowercase letters, digits, dashes)");
if (!a.name) fail("--name is required");
const host = (a.domain ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) fail("--domain must be a host name like app.example.com");
const email = (a["admin-email"] ?? "").toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("--admin-email must be an email address");
if (!/^#[0-9a-f]{6}$/i.test(a.color)) fail("--color must be a hex color like #1e3a8a");

const adminPassword = process.env.ADMIN_PASSWORD ?? "";
if (adminPassword && (adminPassword.length < 10 || adminPassword.length > 128)) fail("ADMIN_PASSWORD must be 10 to 128 characters");
// Same scrypt format as src/lib/password.ts.
const hashPassword = (pw) => {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(pw.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(["scrypt", 16384, 8, 1, salt.toString("base64url"), key.toString("base64url")].join("$")),
    ),
  );
};
const passwordHash = adminPassword ? await hashPassword(adminPassword) : null;

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  await sql.begin(async (tx) => {
    const [taken] = await tx`select host from domains where host = ${host}`;
    if (taken) throw new Error(`domain ${host} is already in use`);
    const colors = { primary: a.color, accent: "#f97316", link: "#2563eb" };
    const [wl] = await tx`insert into whitelabels (slug, name, colors) values (${a.slug}, ${a.name}, ${sql.json(colors)}) returning id`;
    await tx`insert into domains (host, whitelabel_id, is_primary, verify_token, verified_at)
             values (${host}, ${wl.id}, true, ${randomBytes(16).toString("hex")}, ${a.unverified ? null : new Date()})`;
    const [user] = await tx`insert into users (whitelabel_id, email, name, password_hash) values (${wl.id}, ${email}, '', ${passwordHash}) returning id`;
    const perms = { settings: true, workspaces: true, users: true, analytics: true, billing: true };
    await tx`insert into whitelabel_admins (whitelabel_id, user_id, super_admin, permissions) values (${wl.id}, ${user.id}, true, ${sql.json(perms)})`;
    console.log(`Created white-label "${a.name}" (id ${wl.id}) on ${host}; super admin ${email}${passwordHash ? " (password set)" : " (no password yet)"}.`);
    console.log(a.unverified ? `They must verify ${host} via DNS in Admin → Settings.` : `Point ${host} at this server (CNAME), then log in at https://${host}/login`);
  });
} catch (e) {
  fail(e.message);
} finally {
  await sql.end();
}
