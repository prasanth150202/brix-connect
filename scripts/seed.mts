/**
 * Local development seed. Safe to re-run: existing rows are left alone.
 *
 *   npm run db:seed
 *
 * Creates two white-labels so multi-tenancy can be tried locally:
 *   - "brix"  served on localhost / 127.0.0.1     (the platform's own brand)
 *   - "demo"  served on demo.localhost            (an example reseller)
 * and makes SEED_ADMIN_EMAIL a super admin of both.
 */
import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { emptyFlowGraph } from "../src/lib/flows/types";

const client = postgres(process.env.DATABASE_URL!, { max: 1 });
const db = drizzle(client, { schema });

const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@brix.local").toLowerCase();
const allPerms = { settings: true, workspaces: true, users: true, analytics: true, billing: true };

async function upsertWhitelabel(slug: string, name: string, colors: schema.BrandColors, hosts: string[]) {
  let [wl] = await db.select().from(schema.whitelabels).where(eq(schema.whitelabels.slug, slug));
  if (!wl) [wl] = await db.insert(schema.whitelabels).values({ slug, name, colors }).returning();
  for (const [i, host] of hosts.entries()) {
    await db
      .insert(schema.domains)
      .values({ host, whitelabelId: wl.id, isPrimary: i === 0, verifiedAt: new Date() })
      .onConflictDoNothing();
  }

  let [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, wl.id), eq(schema.users.email, adminEmail)));
  if (!user) [user] = await db.insert(schema.users).values({ whitelabelId: wl.id, email: adminEmail, name: "Admin" }).returning();

  await db
    .insert(schema.whitelabelAdmins)
    .values({ whitelabelId: wl.id, userId: user.id, superAdmin: true, permissions: allPerms })
    .onConflictDoNothing();

  const existing = await db.select().from(schema.workspaces).where(eq(schema.workspaces.whitelabelId, wl.id)).limit(1);
  if (existing.length === 0) {
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ whitelabelId: wl.id, name: `${name} Demo Bot`, apiKey: randomBytes(18).toString("base64url"), createdByUserId: user.id })
      .returning();
    await db.insert(schema.workspaceMembers).values({ workspaceId: ws.id, userId: user.id, role: "owner" });
    await db.insert(schema.channels).values({
      workspaceId: ws.id,
      type: "webchat",
      name: "Website chat",
      externalId: `wc_${randomBytes(12).toString("base64url")}`,
      config: { greeting: "Hi! How can we help?" },
    });
    await db.insert(schema.flows).values({
      workspaceId: ws.id,
      name: "Welcome",
      draft: emptyFlowGraph(),
    });
  }
  console.log(`white-label "${slug}" (id ${wl.id}) on ${hosts.join(", ")}; admin ${adminEmail}`);
}

await upsertWhitelabel("brix", "Brix Connect", { primary: "#1e3a8a", accent: "#f97316", link: "#2563eb" }, [
  "localhost",
  "127.0.0.1",
]);
await upsertWhitelabel("demo", "Demo Reseller", { primary: "#07294e", accent: "#fa4659", link: "#003a78" }, [
  "demo.localhost",
]);

await client.end();
