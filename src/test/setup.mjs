// Loaded with `node --import ./src/test/setup.mjs`. Points the app at a throwaway
// `brix_test` database, applies migrations to it, and stubs Next's request modules.
import { registerHooks } from "node:module";
import { installStubs } from "./hooks.mjs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const base = process.env.TEST_DATABASE_ADMIN_URL ?? "postgres://brix:brix@127.0.0.1:5433/brix";
const testUrl = process.env.TEST_DATABASE_URL ?? base.replace(/\/[^/]*$/, "/brix_test");
if (new URL(testUrl).pathname.slice(1) === new URL(base).pathname.slice(1)) throw new Error("test DB must differ from the admin DB");

process.env.DATABASE_URL = testUrl;
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64url");
process.env.NODE_ENV = "test";

installStubs(registerHooks);

try {
  const admin = postgres(base, { max: 1, onnotice: () => {} });
  const name = new URL(testUrl).pathname.slice(1);
  const [exists] = await admin`select 1 from pg_database where datname = ${name}`;
  if (!exists) await admin.unsafe(`create database "${name}"`);
  await admin.end();
  const client = postgres(testUrl, { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
  await client.end();
  process.env.TEST_DB_READY = "1";
} catch (e) {
  console.warn(`[test] database unavailable, DB tests will be skipped: ${e.message}`);
}
