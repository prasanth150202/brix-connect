import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addMember, anonymous, dbReady, makeAdmin, makeUser, makeWhitelabel, makeWorkspace, resetDb, signIn } from "@/test/factories";
import { createSession, getSession, requireManager, requireMember } from "./auth";

describe("auth", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function world() {
    const { wl, host } = await makeWhitelabel();
    const ws = await makeWorkspace(wl.id);
    return { wl, host, ws };
  }

  describe("requireManager / requireMember", () => {
    for (const [role, manager, member] of [
      ["owner", true, true],
      ["admin", true, true],
      ["agent", false, true],
      ["viewer", false, false],
    ] as const) {
      test(`${role}: manager=${manager} member=${member}`, async () => {
        const { wl, host, ws } = await world();
        const user = await makeUser(wl.id);
        await addMember(ws.id, user.id, role);
        await signIn(host, user.id);
        const m = requireManager(String(ws.id), "manage widgets");
        if (manager) assert.equal((await m).role, role);
        else await assert.rejects(m, /don't have permission to manage widgets\./);
        const p = requireMember(String(ws.id));
        if (member) assert.equal((await p).role, role);
        else await assert.rejects(p, /Read-only/);
      });
    }

    test("a user from another workspace is turned away, not given a role", async () => {
      const { wl, host, ws } = await world();
      const stranger = await makeUser(wl.id);
      await signIn(host, stranger.id);
      await assert.rejects(requireManager(String(ws.id), "x"), /NEXT_REDIRECT/);
    });

    test("no session redirects to login", async () => {
      const { host, ws } = await world();
      anonymous(host);
      await assert.rejects(requireManager(String(ws.id), "x"), /NEXT_REDIRECT \/login/);
    });
  });

  describe("impersonation", () => {
    async function support() {
      const { wl, host } = await makeWhitelabel();
      const admin = await makeUser(wl.id);
      await makeAdmin(wl.id, admin.id, { users: true });
      const target = await makeUser(wl.id);
      await signIn(host, admin.id); // sets up the request context for createSession
      await createSession(target.id, admin.id);
      return { wl, host, admin, target };
    }

    test("lets the admin act as the user", async () => {
      const { target, admin } = await support();
      const s = await getSession();
      assert.equal(s?.user.id, target.id);
      assert.equal(s?.impersonatorUserId, admin.id);
    });

    test("expires within a few hours, not the normal 30 days", async () => {
      const { target } = await support();
      const [row] = await db.select().from(schema.sessions).where(eq(schema.sessions.userId, target.id));
      const hours = (row.expiresAt.getTime() - Date.now()) / 3_600_000;
      assert.ok(hours > 0 && hours <= 4.01, `expires in ${hours.toFixed(2)}h`);
    });

    test("ends when the impersonating admin is blocked", async () => {
      const { admin } = await support();
      await db.update(schema.users).set({ blocked: true }).where(eq(schema.users.id, admin.id));
      assert.equal(await getSession(), null);
    });

    test("ends when the impersonating admin loses the users permission", async () => {
      const { admin } = await support();
      await db.update(schema.whitelabelAdmins).set({ permissions: { settings: true, workspaces: true, users: false, analytics: true, billing: true } }).where(eq(schema.whitelabelAdmins.userId, admin.id));
      assert.equal(await getSession(), null);
    });

    test("ends when the impersonating admin is removed as an admin", async () => {
      const { admin } = await support();
      await db.delete(schema.whitelabelAdmins).where(eq(schema.whitelabelAdmins.userId, admin.id));
      assert.equal(await getSession(), null);
    });
  });
});
