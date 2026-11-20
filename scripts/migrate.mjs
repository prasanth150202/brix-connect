/**
 * Apply pending database migrations. Runs at container start, before the server.
 * An advisory lock makes concurrent starts (several containers) wait for each other.
 *
 *   node scripts/migrate.mjs
 */
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}
const client = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  await client`select pg_advisory_lock(727272)`;
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.log("[migrate] database is up to date");
} catch (e) {
  console.error("[migrate] failed:", e);
  process.exitCode = 1;
} finally {
  await client`select pg_advisory_unlock(727272)`.catch(() => {});
  await client.end();
}
