/**
 * The one list of plan features. Adding a feature starts here: the plan form, the stored
 * plan shape, the "not in your plan" message and the plan summaries all derive from it.
 * What remains is gating the feature itself with `assertFeature` / `ent.features.<id>`.
 */
export const PLAN_FEATURES = [
  { id: "ai", label: "AI replies" },
  { id: "broadcasts", label: "Broadcasts" },
  { id: "sequences", label: "Drip sequences" },
  { id: "automations", label: "Triggers & actions" },
  { id: "ecommerce", label: "Product catalog & orders" },
] as const;

export type PlanFeature = (typeof PLAN_FEATURES)[number]["id"];
export type PlanFeatures = Record<PlanFeature, boolean>;

export const ALL_FEATURES = Object.fromEntries(PLAN_FEATURES.map((f) => [f.id, true])) as PlanFeatures;

export const featureLabel = (id: PlanFeature) => PLAN_FEATURES.find((f) => f.id === id)!.label;
