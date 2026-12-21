import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import {
  flowGraphSchema,
  type Block,
  type ConditionRule,
  type FlowAction,
  type FlowGraph,
  type FlowNode,
} from "@/lib/flows/types";
import { addTag, readField, removeTag, tagNames, writeField } from "@/lib/contacts";
import { conversationHistory, generateReply, getAiSettings, systemPrompt } from "@/lib/ai";
import { delayMs } from "@/lib/flows/types";
import { schedule } from "@/lib/jobs";
import { subscribeToSequence, unsubscribeFromSequence } from "@/lib/sequences";
import { getEntitlements, type Entitlements } from "@/lib/billing/entitlements";
import { emit } from "@/lib/automations";
import { moveContactToStage } from "@/lib/pipelines";
import { conversationFor } from "@/lib/messages";
import { countConversion, findEntryPoint, refFromText } from "@/lib/entry-points";
import { bookingToken } from "@/lib/booking";
import { platformOrigin } from "@/lib/tenant-url";
import { recordInbound, sendOutbound, type Contact, type Conversation, type MessageContent } from "@/lib/messages";
import { publish } from "@/lib/realtime";
import { handleShoppingButton, placeOrderInChat, showProducts } from "@/lib/shopping";
import { templateMessageFor } from "@/lib/wa-templates";

type Workspace = typeof schema.workspaces.$inferSelect;
type FlowRow = typeof schema.flows.$inferSelect;

export type Inbound =
  | { kind: "text"; text: string }
  | { kind: "button"; buttonId: string; title: string }
  | { kind: "media"; mediaType: "image" | "video" | "audio" | "file" | "sticker" | "location" | "other"; caption?: string; raw?: unknown };

/** Contacts with this tag get replies while an account is in development mode. */
export const TESTER_TAG = "tester";

/** What the flow logic sees as the message's text. */
const textOf = (i: Inbound) => (i.kind === "text" ? i.text : i.kind === "button" ? i.title : (i.caption ?? ""));

const MAX_STEPS = 50;
const MAX_INPUT_ATTEMPTS = 3;

/** Mutable state for one run of the bot against one contact. */
type Ctx = {
  workspace: Workspace;
  contact: Contact;
  conversation: Conversation;
  tags: Set<string>;
  ent: Entitlements;
};

/* ------------------------------------------------------------------ */
/* Per-contact serialization                                           */
/* ------------------------------------------------------------------ */

// Messages from one contact are processed one at a time so flow state can't race.
// (Single server process for now; a multi-instance deploy moves this to a queue.)
const locks = new Map<number, Promise<unknown>>();
async function withContactLock<T>(contactId: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(contactId) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  locks.set(contactId, run);
  try {
    return await run;
  } finally {
    if (locks.get(contactId) === run) locks.delete(contactId);
  }
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export async function handleInbound(opts: {
  workspace: Workspace;
  contact: Contact;
  conversation: Conversation;
  input: Inbound;
  isNewContact: boolean;
  /** Provider's message id (WhatsApp wamid, Messenger mid...). */
  channelMessageId?: string;
  /** Entry-point code the contact arrived with, if any. */
  ref?: string;
  /** Start this flow regardless of keywords (e.g. Instagram story reply automation). */
  startFlowId?: number;
}): Promise<void> {
  const { input } = opts;
  const ref = opts.ref ?? (input.kind === "text" ? refFromText(input.text) : null);
  await withContactLock(opts.contact.id, async () => {
    const content: MessageContent =
      input.kind === "text" && !input.text && ref
        ? { type: "event", text: "Opened the chat from a link" }
        : input.kind === "text"
          ? { type: "text", text: input.text }
        : input.kind === "button"
          ? { type: "text", text: input.title, raw: { buttonId: input.buttonId } }
          : { type: input.mediaType, caption: input.caption, raw: input.raw };
    await recordInbound(opts.conversation, content, opts.channelMessageId);

    // Re-read: an agent may have taken over since the caller loaded these.
    const [conversation] = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, opts.conversation.id));
    if (!opts.workspace.active || opts.workspace.deletedAt || conversation.mode === "human") return;

    // Subscription inactive: the inbox still gets the message, the bot stays quiet.
    const ent = await getEntitlements(opts.workspace);
    if (!ent.ok) return;
    if (opts.isNewContact && ent.limits.contacts !== null) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.contacts)
        .where(eq(schema.contacts.workspaceId, opts.workspace.id));
      if (n > ent.limits.contacts) {
        await sendOutbound(conversation, { type: "event", text: "Contact limit reached on your plan: the bot didn't reply to this new contact." }, { type: "system" });
        return;
      }
    }

    const ctx: Ctx = {
      workspace: opts.workspace,
      contact: opts.contact,
      conversation,
      tags: new Set(await tagNames(opts.contact.id)),
      ent,
    };

    // In development mode only testers (tagged contacts) get bot replies.
    if (ctx.workspace.devMode && !ctx.tags.has(TESTER_TAG)) return;

    // Arrived through an entry-point link: tag them and start that link's flow.
    if (ref) {
      const ep = await findEntryPoint(ctx.workspace.id, ref);
      if (ep) {
        await countConversion(ep.id);
        if (ep.tag) {
          await addTag(ctx.contact, ep.tag);
          ctx.tags.add(ep.tag);
        }
        const flow = ep.flowId ? await loadFlow(ctx.workspace.id, ep.flowId) : null;
        if (flow) return startFlow(ctx, flow);
      }
    }

    if (opts.startFlowId) {
      const flow = await loadFlow(ctx.workspace.id, opts.startFlowId);
      if (flow) return startFlow(ctx, flow);
    }

    // Cart buttons work from any card, even an old one, and don't disturb a flow that is waiting.
    if (input.kind === "button" && (await handleShoppingButton(ctx, input.buttonId))) return;

    if (await resumeWaiting(ctx, input)) return;

    const text = textOf(input);
    const triggered = await findKeywordFlow(ctx.workspace.id, text);
    if (triggered) return startFlow(ctx, triggered);

    if (opts.isNewContact && ctx.workspace.welcomeFlowId) {
      const flow = await loadFlow(ctx.workspace.id, ctx.workspace.welcomeFlowId);
      if (flow) return startFlow(ctx, flow);
    }
    const ai = await getAiSettings(ctx.workspace.id);
    if (ai?.autoReply && (await aiReply(ctx, ""))) return;

    if (ctx.workspace.fallbackFlowId) {
      const flow = await loadFlow(ctx.workspace.id, ctx.workspace.fallbackFlowId);
      if (flow) return startFlow(ctx, flow);
    }
  });
}

/**
 * Continue a flow after a Wait step (called by the job worker). Skipped if the flow
 * was republished, a human took over, or the account is inactive.
 */
export async function resumeFlowAfterDelay(p: { contactId: number; flowId: number; flowVersion: number; nodeId: string }) {
  const [row] = await db
    .select({ contact: schema.contacts, workspace: schema.workspaces, conversation: schema.conversations })
    .from(schema.contacts)
    .innerJoin(schema.workspaces, eq(schema.contacts.workspaceId, schema.workspaces.id))
    .innerJoin(schema.conversations, eq(schema.conversations.contactId, schema.contacts.id))
    .where(eq(schema.contacts.id, p.contactId));
  if (!row || !row.workspace.active || row.workspace.deletedAt || row.conversation.mode === "human") return;
  const flow = await loadFlow(row.workspace.id, p.flowId);
  if (!flow || flow.row.publishedVersion !== p.flowVersion) return;
  const ent = await getEntitlements(row.workspace);
  if (!ent.ok) return;
  await withContactLock(row.contact.id, async () => {
    const ctx: Ctx = { ...row, tags: new Set(await tagNames(row.contact.id)), ent };
    if (ctx.workspace.devMode && !ctx.tags.has(TESTER_TAG)) return;
    await runFrom(ctx, flow, nextNode(flow.graph, p.nodeId, "next"));
  });
}

/**
 * Run a Triggers & actions rule for a contact (called by the job worker).
 * Returns true if its conditions matched and its actions ran.
 */
export async function runRuleForContact(
  workspace: Workspace,
  contactId: number,
  rule: { conditions: { match: "all" | "any"; rules: ConditionRule[] }; actions: FlowAction[] },
): Promise<boolean> {
  const ent = await getEntitlements(workspace);
  if (!ent.ok || !ent.features.automations) return false;
  const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contactId));
  if (!contact || contact.workspaceId !== workspace.id) return false;
  const conversation = await conversationFor(contact);
  return withContactLock(contact.id, async () => {
    const ctx: Ctx = { workspace, contact, conversation, tags: new Set(await tagNames(contact.id)), ent };
    const results = rule.conditions.rules.map((r) => evaluate(ctx, r));
    const pass = results.length === 0 || (rule.conditions.match === "any" ? results.some(Boolean) : results.every(Boolean));
    if (!pass) return false;
    let jumpTo: number | null = null;
    for (const a of rule.actions) {
      if (a.type === "start_flow") jumpTo = a.flowId;
      else await perform(ctx, a);
    }
    if (jumpTo && ctx.conversation.mode === "bot") {
      const flow = await loadFlow(workspace.id, jumpTo);
      if (flow) await startFlow(ctx, flow);
    }
    return true;
  });
}

/** Ask the workspace's AI for a reply to the conversation so far. Returns true if it replied. */
async function aiReply(ctx: Ctx, extraInstruction: string): Promise<boolean> {
  if (!ctx.ent.features.ai) return false;
  const settings = await getAiSettings(ctx.workspace.id);
  if (!settings) return false;
  let system = systemPrompt(ctx.workspace.name, settings);
  if (extraInstruction.trim()) system += `\n\n## For this reply\n${extraInstruction.trim()}`;
  const result = await generateReply(settings, system, await conversationHistory(ctx.conversation.id));
  if (!result.ok) {
    await sendOutbound(ctx.conversation, { type: "event", text: `AI reply failed: ${result.error}` }, { type: "system" });
    return false;
  }
  await say(ctx, { type: "text", text: result.text, raw: { ai: settings.provider } });
  return true;
}

/** Start a published flow for a contact (also used by "send flow" in the inbox). */
export async function startFlowById(opts: { workspace: Workspace; contact: Contact; conversation: Conversation; flowId: number }) {
  const flow = await loadFlow(opts.workspace.id, opts.flowId);
  if (!flow) return false;
  const ent = await getEntitlements(opts.workspace);
  if (!ent.ok) return false;
  await withContactLock(opts.contact.id, async () => {
    const ctx: Ctx = { ...opts, tags: new Set(await tagNames(opts.contact.id)), ent };
    await startFlow(ctx, flow);
  });
  return true;
}

/* ------------------------------------------------------------------ */
/* Flow loading and triggers                                           */
/* ------------------------------------------------------------------ */

type LoadedFlow = { row: FlowRow; graph: FlowGraph };

async function loadFlow(workspaceId: number, flowId: number): Promise<LoadedFlow | null> {
  const [row] = await db
    .select()
    .from(schema.flows)
    .where(and(eq(schema.flows.id, flowId), eq(schema.flows.workspaceId, workspaceId), isNull(schema.flows.deletedAt)));
  if (!row?.published) return null;
  const parsed = flowGraphSchema.safeParse(row.published);
  return parsed.success ? { row, graph: parsed.data } : null;
}

async function findKeywordFlow(workspaceId: number, rawText: string): Promise<LoadedFlow | null> {
  const text = rawText.trim().toLowerCase();
  if (!text) return null;
  const triggers = await db
    .select()
    .from(schema.keywordTriggers)
    .where(and(eq(schema.keywordTriggers.workspaceId, workspaceId), eq(schema.keywordTriggers.active, true)));
  for (const t of triggers) {
    const hit = t.keywords.some((k) => {
      const kw = k.trim().toLowerCase();
      if (!kw) return false;
      if (t.match === "contains") return text.includes(kw);
      if (t.match === "starts_with") return text.startsWith(kw);
      return text === kw;
    });
    if (hit) {
      const flow = await loadFlow(workspaceId, t.flowId);
      if (flow) return flow;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Waiting state                                                       */
/* ------------------------------------------------------------------ */

async function setWaiting(ctx: Ctx, flow: LoadedFlow, nodeId: string, wait: schema.FlowWait) {
  const values = { contactId: ctx.contact.id, flowId: flow.row.id, flowVersion: flow.row.publishedVersion, nodeId, wait };
  await db
    .insert(schema.contactFlowState)
    .values(values)
    .onConflictDoUpdate({ target: schema.contactFlowState.contactId, set: values });
}

async function clearWaiting(contactId: number) {
  await db.delete(schema.contactFlowState).where(eq(schema.contactFlowState.contactId, contactId));
}

/** Continue a flow that is waiting on this contact. Returns true if the message was consumed. */
async function resumeWaiting(ctx: Ctx, input: Inbound): Promise<boolean> {
  const [state] = await db
    .select()
    .from(schema.contactFlowState)
    .where(eq(schema.contactFlowState.contactId, ctx.contact.id));
  if (!state) return false;

  const flow = await loadFlow(ctx.workspace.id, state.flowId);
  const node = flow?.graph.nodes.find((n) => n.id === state.nodeId);
  if (!flow || !node || flow.row.publishedVersion !== state.flowVersion) {
    await clearWaiting(ctx.contact.id);
    return false;
  }

  if (state.wait.kind === "buttons" && node.type === "message") {
    const text = input.kind === "button" ? null : textOf(input).trim().toLowerCase();
    const button = node.data.buttons.find((b) =>
      input.kind === "button" ? b.id === input.buttonId : b.title.toLowerCase() === text,
    );
    if (!button) {
      // Not an answer to the buttons: let triggers/fallback handle it.
      await clearWaiting(ctx.contact.id);
      return false;
    }
    await clearWaiting(ctx.contact.id);
    await runFrom(ctx, flow, nextNode(flow.graph, node.id, button.id));
    return true;
  }

  if (state.wait.kind === "input" && node.type === "input") {
    const answer = textOf(input).trim();
    const value = validateAnswer(answer, node.data.validation);
    if (value === null) {
      const attempts = state.wait.attempts + 1;
      if (attempts >= MAX_INPUT_ATTEMPTS) {
        await clearWaiting(ctx.contact.id);
        return true;
      }
      await setWaiting(ctx, flow, node.id, { kind: "input", attempts });
      await say(ctx, { type: "text", text: interpolate(ctx, node.data.retryText) });
      return true;
    }
    ctx.contact = await writeField(ctx.contact, node.data.saveTo, value);
    await clearWaiting(ctx.contact.id);
    await runFrom(ctx, flow, nextNode(flow.graph, node.id, "next"));
    return true;
  }

  await clearWaiting(ctx.contact.id);
  return false;
}

function validateAnswer(answer: string, kind: "text" | "email" | "phone" | "number"): string | null {
  if (!answer) return null;
  switch (kind) {
    case "email":
      return z.email().safeParse(answer).success ? answer.toLowerCase() : null;
    case "phone": {
      if (!/^\+?[0-9 ()-]{6,20}$/.test(answer)) return null;
      const digits = answer.replace(/[^0-9]/g, "");
      return digits.length >= 6 ? (answer.startsWith("+") ? "+" : "") + digits : null;
    }
    case "number":
      return Number.isFinite(Number(answer.replace(/,/g, ""))) ? answer.replace(/,/g, "") : null;
    default:
      return answer.slice(0, 1000);
  }
}

/* ------------------------------------------------------------------ */
/* Running nodes                                                       */
/* ------------------------------------------------------------------ */

function nextNode(graph: FlowGraph, sourceId: string, handle: string): string | null {
  return graph.edges.find((e) => e.source === sourceId && e.sourceHandle === handle)?.target ?? null;
}

async function startFlow(ctx: Ctx, flow: LoadedFlow) {
  await clearWaiting(ctx.contact.id);
  const start = flow.graph.nodes.find((n) => n.type === "start");
  if (start) await runFrom(ctx, flow, start.id);
}

async function runFrom(ctx: Ctx, flow: LoadedFlow, nodeId: string | null) {
  const byId = new Map(flow.graph.nodes.map((n) => [n.id, n]));
  let current = nodeId;
  for (let step = 0; current && step < MAX_STEPS; step++) {
    const node: FlowNode | undefined = byId.get(current);
    if (!node) return;
    switch (node.type) {
      case "start":
        current = nextNode(flow.graph, node.id, "next");
        break;

      case "message": {
        const { buttons } = node.data;
        const blocks: Block[] = [...node.data.blocks];
        // Audio can't carry buttons, and a list (4+ buttons) can't carry media: put the buttons on their own line.
        const tail = blocks[blocks.length - 1];
        if (buttons.length && tail && tail.type !== "text" && (tail.type === "audio" || buttons.length > 3)) blocks.push({ type: "text", text: "Choose an option:" });
        for (const [i, block] of blocks.entries()) {
          const last = i === blocks.length - 1;
          await say(ctx, blockContent(ctx, block, last ? buttons : []));
        }
        if (buttons.length) {
          await setWaiting(ctx, flow, node.id, { kind: "buttons" });
          return;
        }
        current = nextNode(flow.graph, node.id, "next");
        break;
      }

      case "input":
        await say(ctx, { type: "text", text: interpolate(ctx, node.data.prompt) });
        await setWaiting(ctx, flow, node.id, { kind: "input", attempts: 0 });
        return;

      case "condition": {
        const results = node.data.rules.map((r) => evaluate(ctx, r));
        const pass = node.data.match === "any" ? results.some(Boolean) : results.every(Boolean);
        current = nextNode(flow.graph, node.id, pass ? "true" : "false");
        break;
      }

      case "action": {
        let jumpTo: number | null = null;
        for (const a of node.data.actions) {
          if (a.type === "start_flow") jumpTo = a.flowId;
          else await perform(ctx, a);
        }
        // "Start a flow" hands the contact over to that flow; this one ends here.
        if (jumpTo) {
          const target = await loadFlow(ctx.workspace.id, jumpTo);
          if (target && target.row.id !== flow.row.id) await startFlow(ctx, target);
          return;
        }
        current = nextNode(flow.graph, node.id, "next");
        break;
      }

      case "delay":
        if (nextNode(flow.graph, node.id, "next")) {
          await schedule({
            type: "flow.resume",
            workspaceId: ctx.workspace.id,
            payload: { contactId: ctx.contact.id, flowId: flow.row.id, flowVersion: flow.row.publishedVersion, nodeId: node.id },
            runAt: new Date(Date.now() + delayMs(node.data.amount, node.data.unit)),
          });
        }
        return;

      case "ai":
        await aiReply(ctx, node.data.instruction);
        current = nextNode(flow.graph, node.id, "next");
        break;

      case "products":
        await showProducts(ctx, { text: interpolate(ctx, node.data.text), categoryId: node.data.categoryId || null });
        current = nextNode(flow.graph, node.id, "next");
        break;

      case "checkout":
        await placeOrderInChat(ctx, interpolate(ctx, node.data.note));
        current = nextNode(flow.graph, node.id, "next");
        break;

      case "template": {
        const built = await templateMessageFor(ctx.contact, node.data, (t) => interpolate(ctx, t));
        let sent = false;
        if (built.ok) {
          const msg = await sendOutbound(ctx.conversation, built.content, { type: "bot" });
          sent = msg.status !== "failed";
        } else {
          // Leave a note the team can see in the conversation.
          await sendOutbound(ctx.conversation, { type: "event", text: `Template not sent: ${built.error}` }, { type: "system" });
        }
        current = nextNode(flow.graph, node.id, sent ? "sent" : "failed");
        break;
      }

      case "booking": {
        const [cal] = await db
          .select({ id: schema.calendars.id, active: schema.calendars.active })
          .from(schema.calendars)
          .where(and(eq(schema.calendars.id, node.data.calendarId), eq(schema.calendars.workspaceId, ctx.workspace.id)));
        if (cal?.active) {
          const link = `${await platformOrigin(ctx.workspace.whitelabelId)}/book/${cal.id}?t=${bookingToken(ctx.contact.id, cal.id)}`;
          await say(ctx, { type: "text", text: `${interpolate(ctx, node.data.text)}\n${link}` });
        }
        current = nextNode(flow.graph, node.id, "next");
        break;
      }
    }
  }
}

function blockContent(ctx: Ctx, block: Block, buttons: { id: string; title: string }[]): MessageContent {
  const btns = buttons.length ? buttons.map((b) => ({ id: b.id, title: b.title })) : undefined;
  if (block.type === "audio") return { type: "audio", url: block.url };
  if (block.type !== "text") {
    const type = block.type === "document" ? "file" : block.type;
    return { type, url: block.url, caption: block.caption ? interpolate(ctx, block.caption) : undefined, buttons: btns };
  }
  return { type: "text", text: interpolate(ctx, block.text), buttons: btns };
}

async function say(ctx: Ctx, content: MessageContent) {
  await sendOutbound(ctx.conversation, content, { type: "bot" });
}

/** Replace {{name}}, {{email}}, {{phone}} and {{custom field}} with the contact's values. */
function interpolate(ctx: Ctx, text: string): string {
  return text.replace(/\{\{\s*([^{}]{1,60}?)\s*\}\}/g, (_, field: string) => readField(ctx.contact, field));
}

function evaluate(ctx: Ctx, rule: ConditionRule): boolean {
  switch (rule.subject) {
    case "tag": {
      const has = ctx.tags.has(rule.value.trim());
      return rule.op === "has" ? has : !has;
    }
    case "channel":
      return rule.op === "eq" ? ctx.contact.channelType === rule.value : ctx.contact.channelType !== rule.value;
    case "field": {
      const actual = readField(ctx.contact, rule.field).trim();
      const expected = rule.value.trim();
      switch (rule.op) {
        case "is_set":
          return actual !== "";
        case "not_set":
          return actual === "";
        case "eq":
          return actual.toLowerCase() === expected.toLowerCase();
        case "neq":
          return actual.toLowerCase() !== expected.toLowerCase();
        case "contains":
          return actual.toLowerCase().includes(expected.toLowerCase());
        case "gt":
        case "lt": {
          const a = Number(actual);
          const b = Number(expected);
          if (!Number.isFinite(a) || !Number.isFinite(b) || actual === "") return false;
          return rule.op === "gt" ? a > b : a < b;
        }
      }
    }
  }
}

async function perform(ctx: Ctx, action: FlowAction) {
  switch (action.type) {
    case "add_tag":
      await addTag(ctx.contact, action.tag);
      ctx.tags.add(action.tag.trim());
      return;
    case "remove_tag":
      await removeTag(ctx.contact, action.tag);
      ctx.tags.delete(action.tag.trim());
      return;
    case "set_field":
      ctx.contact = await writeField(ctx.contact, action.field, interpolate(ctx, action.value));
      return;
    case "clear_field":
      ctx.contact = await writeField(ctx.contact, action.field, null);
      return;
    case "unsubscribe":
      await db.update(schema.contacts).set({ subscribed: false }).where(eq(schema.contacts.id, ctx.contact.id));
      return;
    case "subscribe_sequence":
      if (ctx.ent.features.sequences) await subscribeToSequence(ctx.contact, action.sequenceId);
      return;
    case "move_to_stage":
      await moveContactToStage(ctx.workspace.id, ctx.contact.id, action.pipelineId, action.stageId);
      return;
    case "start_flow":
      return; // handled by the caller (it ends the current flow)
    case "unsubscribe_sequence":
      await unsubscribeFromSequence(ctx.contact.id, action.sequenceId);
      return;
    case "handover": {
      await db.update(schema.conversations).set({ mode: "human" }).where(eq(schema.conversations.id, ctx.conversation.id));
      ctx.conversation = { ...ctx.conversation, mode: "human" };
      await sendOutbound(
        ctx.conversation,
        { type: "event", text: action.note ? `Handed over to a human: ${action.note}` : "Handed over to a human" },
        { type: "system" },
      );
      await publish(ctx.workspace.id, { type: "conversation", conversationId: ctx.conversation.id });
      await emit(ctx.workspace.id, "handed_over", ctx.contact.id);
      return;
    }
  }
}
