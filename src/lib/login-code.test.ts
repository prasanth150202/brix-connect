import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { anonymous, dbReady, makeWhitelabel, resetDb } from "@/test/factories";
import { verifyLoginCode } from "./auth";
import { authSecret } from "./env";

describe("email login codes", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  const EMAIL = "pat@example.com";
  const CODE = "123456";

  async function issue() {
    const { wl, host } = await makeWhitelabel({ signupEnabled: true });
    anonymous(host);
    const hash = createHmac("sha256", authSecret()).update(`${wl.id}:${EMAIL}:${CODE}`).digest("hex");
    const [row] = await db.insert(schema.loginCodes).values({ whitelabelId: wl.id, email: EMAIL, codeHash: hash, expiresAt: new Date(Date.now() + 600_000) }).returning();
    return { wl, row };
  }
  const attempts = async (id: number) => (await db.select().from(schema.loginCodes).where(eq(schema.loginCodes.id, id)))[0].attempts;

  test("the right code signs in, once", async () => {
    const { wl } = await issue();
    assert.equal((await verifyLoginCode(wl, EMAIL, CODE)).ok, true);
    assert.equal((await verifyLoginCode(wl, EMAIL, CODE)).ok, false);
  });

  test("a wrong code is rejected and counted", async () => {
    const { wl, row } = await issue();
    assert.equal((await verifyLoginCode(wl, EMAIL, "000000")).ok, false);
    assert.equal(await attempts(row.id), 1);
  });

  test("after five wrong guesses even the right code is refused", async () => {
    const { wl } = await issue();
    for (let i = 0; i < 5; i++) await verifyLoginCode(wl, EMAIL, "00000" + i);
    assert.equal((await verifyLoginCode(wl, EMAIL, CODE)).ok, false);
  });

  test("parallel guesses cannot exceed the five-attempt cap", async () => {
    const { wl, row } = await issue();
    await Promise.all(Array.from({ length: 40 }, (_, i) => verifyLoginCode(wl, EMAIL, String(100000 + i))));
    assert.ok((await attempts(row.id)) <= 5, `${await attempts(row.id)} guesses were evaluated`);
  });
});
