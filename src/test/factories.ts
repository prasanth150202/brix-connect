import { createHash, randomBytes } from "node:crypto";
import { after } from "node:test";
import { sql } from "drizzle-orm";
import { db, pg, schema } from "@/db";
import { setRequest } from "./stubs/next-headers";

export const dbReady = process.env.TEST_DB_READY === "1";
// The pool would keep the test process alive after the last test.
after(() => pg.end({ timeout: 2 }));
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

/** Empty every table so each test starts clean. */
export async function resetDb() {
  const rows = await db.execute<{ tablename: string }>(sql`select tablename from pg_tables where schemaname = 'public' and tablename not like '\\_\\_%' and tablename <> 'drizzle_migrations'`);
  const names = rows.map((r) => `"${r.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`truncate ${names} restart identity cascade`));
}

export async function makeWhitelabel(over: Partial<typeof schema.whitelabels.$inferInsert> = {}) {
  const slug = `wl-${uniq()}`;
  const [wl] = await db
    .insert(schema.whitelabels)
    .values({ slug, name: slug, colors: { primary: "#000000" } as never, ...over })
    .returning();
  const host = `${slug}.test`;
  await db.insert(schema.domains).values({ host, whitelabelId: wl.id, isPrimary: true, verifiedAt: new Date() });
  return { wl, host };
}

export async function makeUser(whitelabelId: number, over: Partial<typeof schema.users.$inferInsert> = {}) {
  const [u] = await db
    .insert(schema.users)
    .values({ whitelabelId, email: `u-${uniq()}@example.com`, ...over })
    .returning();
  return u;
}

export async function makeWorkspace(whitelabelId: number, over: Partial<typeof schema.workspaces.$inferInsert> = {}) {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ whitelabelId, name: `ws-${uniq()}`, apiKey: randomBytes(12).toString("hex"), ...over })
    .returning();
  return w;
}

export async function addMember(workspaceId: number, userId: number, role: "owner" | "admin" | "agent" | "viewer") {
  await db.insert(schema.workspaceMembers).values({ workspaceId, userId, role });
}

export async function makeAdmin(whitelabelId: number, userId: number, permissions: Partial<schema.AdminPermissions> = {}, superAdmin = false) {
  await db.insert(schema.whitelabelAdmins).values({
    whitelabelId,
    userId,
    superAdmin,
    permissions: { settings: false, workspaces: false, users: false, analytics: false, billing: false, ...permissions },
  });
}

/** Create a session row and make it the cookie on the "current request" for `host`. */
export async function signIn(host: string, userId: number, opts: { impersonatorUserId?: number; expiresAt?: Date } = {}) {
  const token = randomBytes(24).toString("base64url");
  await db.insert(schema.sessions).values({
    tokenHash: createHash("sha256").update(token).digest("hex"),
    userId,
    impersonatorUserId: opts.impersonatorUserId ?? null,
    expiresAt: opts.expiresAt ?? new Date(Date.now() + 3_600_000),
  });
  setRequest({ host, cookies: { brix_session: token } });
}

export function anonymous(host: string) {
  setRequest({ host });
}

/** A contact on a (not necessarily connected) WhatsApp channel type. */
export async function makeContact(workspaceId: number, over: Partial<typeof schema.contacts.$inferInsert> = {}) {
  const [c] = await db
    .insert(schema.contacts)
    .values({ workspaceId, channelType: "whatsapp", externalId: `91${uniq()}`, name: "Test", ...over })
    .returning();
  return c;
}

export async function makeProduct(workspaceId: number, over: Partial<typeof schema.products.$inferInsert> = {}) {
  const [p] = await db
    .insert(schema.products)
    .values({ workspaceId, name: `Product ${uniq()}`, priceMinor: 10_000, ...over })
    .returning();
  return p;
}
