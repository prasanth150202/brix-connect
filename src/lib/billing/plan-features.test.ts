import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_FEATURES, PLAN_FEATURES, featureLabel } from "./plan-features";

test("ALL_FEATURES turns on every listed feature and nothing else", () => {
  assert.deepEqual(Object.keys(ALL_FEATURES).sort(), PLAN_FEATURES.map((f) => f.id).sort());
  assert.ok(Object.values(ALL_FEATURES).every((v) => v === true));
});

test("every feature has a unique id and a label", () => {
  assert.equal(new Set(PLAN_FEATURES.map((f) => f.id)).size, PLAN_FEATURES.length);
  for (const f of PLAN_FEATURES) assert.ok(featureLabel(f.id).length > 0);
});
