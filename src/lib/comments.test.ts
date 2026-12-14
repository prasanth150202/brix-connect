import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { encryptAll } from "./crypto";
import { handleComment } from "./comments";

describe("comment automations", { skip: !dbReady && "test database unavailable" }, () => {
  let calls: string[];
  beforeEach(async () => {
    await resetDb();
    calls = [];
    // Meta's Graph API is the only network edge: record calls, answer "ok".
    mock.method(globalThis, "fetch", async (url: string | URL) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ id: "1" }), { status: 200, headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => mock.restoreAll());

  async function setup(opts: { features?: Partial<typeof ALL_FEATURES>; paid?: boolean; workspace?: Partial<typeof schema.workspaces.$inferInsert> } = {}) {
    const { wl } = await makeWhitelabel();
    const [plan] = await db
      .insert(schema.plans)
      .values({ whitelabelId: wl.id, name: "P", isDefault: true, priceAmount: opts.paid ? 99_900 : 0, limits: { contacts: null, channels: null, members: null }, features: { ...ALL_FEATURES, ...opts.features } })
      .returning();
    const workspace = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active", ...opts.workspace });
    const [channel] = await db
      .insert(schema.channels)
      .values({ workspaceId: workspace.id, type: "messenger", name: "FB", externalId: `page-${workspace.id}`, secrets: encryptAll({ pageAccessToken: "tok" }) })
      .returning();
    await db.insert(schema.commentAutomations).values({ workspaceId: workspace.id, channelId: channel.id, name: "r", publicReplies: ["Thanks!"], privateReply: "DM sent" });
    return { workspace, channel };
  }
  const comment = { kind: "comment", platform: "messenger", commentId: "c1", postId: "p1", text: "price?", fromId: "u1", fromName: "Asha K" } as const;
  const triggered = async (workspaceId: number) => (await db.select().from(schema.commentAutomations).where(eq(schema.commentAutomations.workspaceId, workspaceId)))[0].triggered;

  test("replies publicly and privately when the account is in good standing", async () => {
    const { workspace, channel } = await setup();
    await handleComment(channel, workspace, comment);
    assert.equal(calls.length, 2);
    assert.equal(await triggered(workspace.id), 1);
  });

  for (const [name, mk] of [
    ["the plan does not include automations", () => setup({ features: { automations: false } })],
    ["the workspace is deactivated", () => setup({ workspace: { active: false } })],
    ["the workspace is in dev mode", () => setup({ workspace: { devMode: true } })],
    ["a paid subscription has lapsed", () => setup({ paid: true, workspace: { subscriptionStatus: "cancelled", currentPeriodEnd: new Date(Date.now() - 86_400_000) } })],
  ] as const) {
    test(`stays silent when ${name}`, async () => {
      const { workspace, channel } = await mk();
      await handleComment(channel, workspace, comment);
      assert.deepEqual(calls, []);
      assert.equal(await triggered(workspace.id), 0);
    });
  }
});
