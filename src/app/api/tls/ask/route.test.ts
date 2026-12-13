import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, resetDb } from "@/test/factories";
import { GET } from "./route";

const ask = (domain?: string) => GET(new NextRequest(`http://localhost/api/tls/ask${domain === undefined ? "" : `?domain=${encodeURIComponent(domain)}`}`));

describe("GET /api/tls/ask (on-demand certificates)", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  test("a verified domain of an active white-label gets a certificate", async () => {
    const { host } = await makeWhitelabel();
    assert.equal((await ask(host)).status, 200);
  });

  test("an unverified domain does not", async () => {
    const { wl } = await makeWhitelabel();
    await db.insert(schema.domains).values({ host: "pending.example.org", whitelabelId: wl.id });
    assert.equal((await ask("pending.example.org")).status, 404);
  });

  test("a verified domain of a deactivated white-label does not", async () => {
    const { wl, host } = await makeWhitelabel();
    await db.update(schema.whitelabels).set({ active: false }).where(eq(schema.whitelabels.id, wl.id));
    assert.equal((await ask(host)).status, 404);
  });

  test("an unknown domain does not, and a missing one is a bad request", async () => {
    assert.equal((await ask("nobody.example.net")).status, 404);
    assert.equal((await ask()).status, 400);
  });

  test("the domain is matched case-insensitively", async () => {
    const { host } = await makeWhitelabel();
    assert.equal((await ask(host.toUpperCase())).status, 200);
  });
});
