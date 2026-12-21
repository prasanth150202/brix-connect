/**
 * Flow graph format. Shared by the editor (browser), the save/publish actions and
 * the runtime engine, so keep this file free of server-only imports.
 *
 * A flow is a directed graph. Each node has typed `data`; edges connect a node's
 * named output handle (`sourceHandle`) to another node. Handles per node type:
 *   start     -> "next"
 *   message   -> one handle per button id, or "next" when it has no buttons
 *   input     -> "next"
 *   condition -> "true" | "false"
 *   action    -> "next"
 *   delay     -> "next" (continues later, via a scheduled job)
 *   ai        -> "next" (after the AI's reply)
 *   template  -> "sent" | "failed" (WhatsApp template message; "failed" also when the contact isn't on WhatsApp)
 *   booking   -> "next" (after sending the booking link)
 *   products  -> "next" (after sending the product cards)
 *   checkout  -> "next" (after placing the order, or saying the cart is empty)
 */
import { z } from "zod";

const id = z.string().min(1).max(64);
const shortText = z.string().max(100);
const longText = z.string().max(4096);

export const buttonSchema = z.object({ id, title: z.string().trim().min(1).max(20) });

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: longText }),
  z.object({ type: z.literal("image"), url: z.string().max(2000), caption: longText.optional() }),
  z.object({ type: z.literal("video"), url: z.string().max(2000), caption: longText.optional() }),
  z.object({ type: z.literal("document"), url: z.string().max(2000), caption: longText.optional() }),
  // Audio has no caption on any channel.
  z.object({ type: z.literal("audio"), url: z.string().max(2000) }),
]);

/** Most buttons a message can have. Up to 3 go out as reply buttons; 4 or more as a list the contact opens. */
export const MAX_BUTTONS = 10;

/** Built-in contact attributes; anything else is a custom field name. */
export const BUILTIN_FIELDS = ["name", "email", "phone"] as const;
const fieldName = z.string().trim().min(1).max(60);

export const conditionRuleSchema = z.discriminatedUnion("subject", [
  z.object({ subject: z.literal("tag"), op: z.enum(["has", "not_has"]), value: shortText }),
  z.object({
    subject: z.literal("field"),
    field: fieldName,
    op: z.enum(["eq", "neq", "contains", "is_set", "not_set", "gt", "lt"]),
    value: shortText.default(""),
  }),
  z.object({ subject: z.literal("channel"), op: z.enum(["eq", "neq"]), value: shortText }),
]);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_tag"), tag: shortText }),
  z.object({ type: z.literal("remove_tag"), tag: shortText }),
  z.object({ type: z.literal("set_field"), field: fieldName, value: longText }),
  z.object({ type: z.literal("clear_field"), field: fieldName }),
  z.object({ type: z.literal("handover"), note: shortText.optional() }),
  z.object({ type: z.literal("unsubscribe") }),
  z.object({ type: z.literal("subscribe_sequence"), sequenceId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("unsubscribe_sequence"), sequenceId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("start_flow"), flowId: z.number().int().nonnegative() }),
  z.object({ type: z.literal("move_to_stage"), pipelineId: z.number().int().nonnegative(), stageId: z.string().max(40) }),
]);

const position = z.object({ x: z.number().finite(), y: z.number().finite() });

export const nodeSchema = z.discriminatedUnion("type", [
  z.object({
    id,
    type: z.literal("start"),
    position,
    data: z.object({
      keywords: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
      match: z.enum(["exact", "contains", "starts_with"]).default("exact"),
    }),
  }),
  z.object({
    id,
    type: z.literal("message"),
    position,
    data: z.object({ blocks: z.array(blockSchema).max(10), buttons: z.array(buttonSchema).max(MAX_BUTTONS).default([]) }),
  }),
  z.object({
    id,
    type: z.literal("input"),
    position,
    data: z.object({
      prompt: longText,
      saveTo: fieldName,
      validation: z.enum(["text", "email", "phone", "number"]).default("text"),
      retryText: longText.default("Sorry, that doesn't look right. Please try again."),
    }),
  }),
  z.object({
    id,
    type: z.literal("condition"),
    position,
    data: z.object({ match: z.enum(["all", "any"]).default("all"), rules: z.array(conditionRuleSchema).max(20) }),
  }),
  z.object({
    id,
    type: z.literal("action"),
    position,
    data: z.object({ actions: z.array(actionSchema).max(20) }),
  }),
  z.object({
    id,
    type: z.literal("delay"),
    position,
    data: z.object({ amount: z.number().int().min(1).max(10_000), unit: z.enum(["minutes", "hours", "days"]) }),
  }),
  z.object({
    id,
    type: z.literal("template"),
    position,
    data: z.object({
      /** Which approved WhatsApp template to send; looked up on the contact's own WhatsApp number when it runs. */
      name: z.string().max(512).default(""),
      language: z.string().max(20).default(""),
      /** Values for the body's {{1}}… in order. May use {{field}} for contact fields, e.g. {{name}}. */
      params: z.array(z.string().max(300)).max(20).default([]),
      /** Value for a text header's {{1}}. */
      header: z.string().max(300).default(""),
      /** Values for link buttons' {{1}}, in the order those buttons appear. */
      buttonParams: z.array(z.string().max(300)).max(2).default([]),
    }),
  }),
  z.object({
    id,
    type: z.literal("booking"),
    position,
    data: z.object({ calendarId: z.number().int().nonnegative(), text: longText.default("Pick a time that suits you:") }),
  }),
  z.object({
    id,
    type: z.literal("products"),
    position,
    // categoryId 0 = every category
    data: z.object({ text: longText.default("Here's what we have:"), categoryId: z.number().int().nonnegative().default(0) }),
  }),
  z.object({
    id,
    type: z.literal("checkout"),
    position,
    data: z.object({ note: longText.default("") }),
  }),
  z.object({
    id,
    type: z.literal("ai"),
    position,
    data: z.object({ instruction: longText.default("") }),
  }),
]);

export const edgeSchema = z.object({ id, source: id, sourceHandle: z.string().max(64), target: id });

export const flowGraphSchema = z.object({
  version: z.literal(1),
  nodes: z.array(nodeSchema).max(300),
  edges: z.array(edgeSchema).max(1000),
});

export type FlowGraph = z.infer<typeof flowGraphSchema>;
export type FlowNode = z.infer<typeof nodeSchema>;
export type FlowEdge = z.infer<typeof edgeSchema>;
export type NodeType = FlowNode["type"];
export type Block = z.infer<typeof blockSchema>;
export type FlowButton = z.infer<typeof buttonSchema>;
export type ConditionRule = z.infer<typeof conditionRuleSchema>;
export type FlowAction = z.infer<typeof actionSchema>;

export function emptyFlowGraph(): FlowGraph {
  return {
    version: 1,
    nodes: [{ id: "start", type: "start", position: { x: 0, y: 120 }, data: { keywords: [], match: "exact" } }],
    edges: [],
  };
}

/** Output handles a node exposes, used by the editor and to drop dangling edges. */
export function outputHandles(node: FlowNode): string[] {
  switch (node.type) {
    case "message":
      return node.data.buttons.length ? node.data.buttons.map((b) => b.id) : ["next"];
    case "condition":
      return ["true", "false"];
    case "template":
      return ["sent", "failed"];
    default:
      return ["next"];
  }
}

/** Problems that block publishing. Drafts may be saved in any state. */
export function validateForPublish(graph: FlowGraph): string[] {
  const errors: string[] = [];
  const starts = graph.nodes.filter((n) => n.type === "start");
  if (starts.length !== 1) errors.push("A flow needs exactly one Start node.");
  const ids = new Set(graph.nodes.map((n) => n.id));
  if (ids.size !== graph.nodes.length) errors.push("Two nodes share the same id.");
  for (const n of graph.nodes) {
    if (n.type === "message" && n.data.blocks.length === 0) errors.push("A message node has no content.");
    if (n.type === "message" && n.data.blocks.some((b) => b.type === "text" && !b.text.trim()))
      errors.push("A message node has an empty text block.");
    if (n.type === "message" && n.data.blocks.some((b) => b.type !== "text" && !/^https:\/\//.test(b.url)))
      errors.push("Image, video, document and audio blocks need an https:// link.");
    if (n.type === "input" && !n.data.prompt.trim()) errors.push("A question node has no question text.");
    if (n.type === "condition" && n.data.rules.length === 0) errors.push("A condition node has no rules.");
    if (n.type === "template" && (!n.data.name || !n.data.language)) errors.push("A template step has no template selected.");
    if (n.type === "booking" && !n.data.calendarId) errors.push("A booking step has no calendar selected.");
    if (n.type === "action" && n.data.actions.some((a) => (a.type === "subscribe_sequence" || a.type === "unsubscribe_sequence") && !a.sequenceId))
      errors.push("A sequence action has no sequence selected.");
    if (n.type === "action" && n.data.actions.some((a) => a.type === "start_flow" && !a.flowId)) errors.push("A “start flow” action has no flow selected.");
    if (n.type === "action" && n.data.actions.some((a) => a.type === "move_to_stage" && (!a.pipelineId || !a.stageId)))
      errors.push("A pipeline action has no stage selected.");
  }
  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) errors.push("A connection points to a deleted node.");
  }
  return [...new Set(errors)];
}

/** Remove edges whose node or handle no longer exists; keep one edge per output handle. */
export function cleanEdges(graph: FlowGraph): FlowGraph {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const edges = graph.edges.filter((e) => {
    const src = byId.get(e.source);
    if (!src || !byId.has(e.target) || !outputHandles(src).includes(e.sourceHandle)) return false;
    const key = `${e.source}:${e.sourceHandle}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...graph, edges };
}

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;
export function delayMs(amount: number, unit: keyof typeof UNIT_MS): number {
  return amount * UNIT_MS[unit];
}

/**
 * Make a flow portable to another bot account: clear references to this account's
 * sequences, flows and pipeline stages (the installer picks their own before publishing).
 */
export function stripAccountRefs(graph: FlowGraph): FlowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.type !== "action"
        ? n
        : {
            ...n,
            data: {
              actions: n.data.actions.map((a) =>
                a.type === "subscribe_sequence" || a.type === "unsubscribe_sequence"
                  ? { ...a, sequenceId: 0 }
                  : a.type === "start_flow"
                    ? { ...a, flowId: 0 }
                    : a.type === "move_to_stage"
                      ? { ...a, pipelineId: 0, stageId: "" }
                      : a,
              ),
            },
          },
    ).map((n) =>
      n.type === "booking" ? { ...n, data: { ...n.data, calendarId: 0 } } : n.type === "products" ? { ...n, data: { ...n.data, categoryId: 0 } } : n,
    ),
  };
}
