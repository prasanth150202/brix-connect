import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { anonymous, dbReady, makeUser, makeWhitelabel, resetDb } from "@/test/factories";
import { loginWithPassword } from "./auth";
import { dummyHash, hashPassword, passwordProblem, verifyPassword } from "./password";

describe("password hashing", () => {
  test("a hash verifies only the right password", async () => {
    const h = await hashPassword("correct horse battery");
    assert.match(h, /^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
    assert.equal(await verifyPassword("correct horse battery", h), true);
    assert.equal(await verifyPassword("correct horse batterx", h), false);
    assert.equal(await verifyPassword("", h), false);
  });

  test("the same password hashes differently each time (random salt)", async () => {
    assert.notEqual(await hashPassword("same password 1"), await hashPassword("same password 1"));
  });

  test("malformed, missing or oversized-cost hashes just fail", async () => {
    for (const bad of [null, undefined, "", "plain", "scrypt$1$2", "bcrypt$16384$8$1$aaaa$bbbb", "scrypt$16384$8$1$$", "scrypt$99999999$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"]) {
      assert.equal(await verifyPassword("whatever password", bad), false, String(bad));
    }
  });

  test("an over-long password is refused without hashing it", async () => {
    const h = await hashPassword("a valid password");
    assert.equal(await verifyPassword("x".repeat(500), h), false);
  });

  test("the dummy hash never matches", async () => {
    assert.equal(await verifyPassword("anything at all", await dummyHash()), false);
  });

  test("length rules", () => {
    assert.ok(passwordProblem("short"));
    assert.ok(passwordProblem("x".repeat(129)));
    assert.equal(passwordProblem("long enough pw"), null);
  });

  test("scripts/set-password.mjs writes a hash this module verifies", { skip: !dbReady && "test database unavailable" }, async () => {
    await resetDb();
    const { wl, host } = await makeWhitelabel();
    const u = await makeUser(wl.id, { email: "ops@example.com" });
    const out = execFileSync(process.execPath, ["scripts/set-password.mjs", "--domain", host, "--email", "OPS@example.com"], {
      env: { ...process.env, NEW_PASSWORD: "script set password 1" },
      encoding: "utf8",
    });
    assert.match(out, /Password set/);
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
    assert.equal(await verifyPassword("script set password 1", row.passwordHash), true);
    assert.equal(await verifyPassword("script set password 2", row.passwordHash), false);
  });
});

describe("password login", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  const PW = "a decent password 42";

  async function setup(over: Partial<typeof schema.users.$inferInsert> = {}) {
    const { wl, host } = await makeWhitelabel();
    anonymous(host);
    const u = await makeUser(wl.id, { email: "pat@example.com", name: "Pat", passwordHash: await hashPassword(PW), ...over });
    return { wl, u };
  }
  const sessions = async () => (await db.select().from(schema.sessions)).length;

  test("the right email and password sign in and start a session", async () => {
    const { wl } = await setup();
    const r = await loginWithPassword(wl, "  Pat@Example.com ", PW);
    assert.deepEqual(r, { ok: true, isNewUser: false });
    assert.equal(await sessions(), 1);
  });

  test("a wrong password is refused with the generic message and no session", async () => {
    const { wl } = await setup();
    const r = await loginWithPassword(wl, "pat@example.com", "not the password");
    assert.deepEqual(r, { ok: false, error: "Incorrect email or password." });
    assert.equal(await sessions(), 0);
  });

  test("an unknown email gets the same answer as a wrong password", async () => {
    const { wl } = await setup();
    assert.deepEqual(await loginWithPassword(wl, "nobody@example.com", PW), { ok: false, error: "Incorrect email or password." });
  });

  test("an account with no password cannot sign in, whatever is typed", async () => {
    const { wl } = await setup({ passwordHash: null });
    for (const pw of [PW, "", "null", "undefined"]) {
      assert.equal((await loginWithPassword(wl, "pat@example.com", pw)).ok, false);
    }
    assert.equal(await sessions(), 0);
  });

  test("a blocked user is refused even with the right password", async () => {
    const { wl } = await setup({ blocked: true });
    const r = await loginWithPassword(wl, "pat@example.com", PW);
    assert.equal(r.ok, false);
    assert.equal(await sessions(), 0);
  });

  test("a password only works on its own white-label", async () => {
    await setup();
    const other = await makeWhitelabel();
    assert.equal((await loginWithPassword(other.wl, "pat@example.com", PW)).ok, false);
  });

  test("a user with no name yet is flagged so the form asks for it", async () => {
    const { wl } = await setup({ name: "" });
    assert.deepEqual(await loginWithPassword(wl, "pat@example.com", PW), { ok: true, isNewUser: true });
  });
});
