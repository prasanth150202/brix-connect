import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { assertFeature, LimitError } from "./entitlements";
import { ALL_FEATURES, PLAN_FEATURES } from "./plan-features";

describe("the ecommerce plan feature", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function workspaceOnPlan(features: unknown, name = "Plan") {
    const { wl } = await makeWhitelabel();
    const [plan] = await db
      .insert(schema.plans)
      .values({ whitelabelId: wl.id, name, isDefault: true, limits: { contacts: null, channels: null, members: null }, features: features as never })
      .returning();
    return makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
  }

  test("is a listed plan feature", () => {
    assert.ok(PLAN_FEATURES.some((f) => f.id === "ecommerce"));
    assert.equal(ALL_FEATURES.ecommerce, true);
  });

  test("an account on a plan that includes it can use it", async () => {
    await assert.doesNotReject(assertFeature(await workspaceOnPlan(ALL_FEATURES), "ecommerce"));
  });

  test("an account on a plan with it switched off is refused with a message naming the plan", async () => {
    const ws = await workspaceOnPlan({ ...ALL_FEATURES, ecommerce: false }, "Starter");
    await assert.rejects(assertFeature(ws, "ecommerce"), (e) => e instanceof LimitError && /aren't included in your Starter plan/.test(e.message));
  });

  test("a plan saved before the feature existed does not get it for free", async () => {
    const { ecommerce: _omit, ...legacy } = ALL_FEATURES;
    void _omit;
    await assert.rejects(assertFeature(await workspaceOnPlan(legacy, "Legacy"), "ecommerce"), LimitError);
  });

  test("an account with no billing set up has every feature", async () => {
    const { wl } = await makeWhitelabel();
    await assert.doesNotReject(assertFeature(await makeWorkspace(wl.id), "ecommerce"));
  });
});
