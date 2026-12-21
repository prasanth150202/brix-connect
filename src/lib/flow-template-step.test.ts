import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { whatsappPayload } from "@/lib/channels/whatsapp";
import { startFlowById } from "@/lib/engine";
import { cleanEdges, flowGraphSchema, outputHandles, validateForPublish, type FlowGraph } from "@/lib/flows/types";
import { conversationFor } from "@/lib/messages";
import { encryptAll } from "@/lib/crypto";
import { templateInputs } from "@/lib/wa-template-spec";
import { templateProblems } from "@/lib/wa-templates";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";

describe("whatsappPayload for templates", () => {
  const send = (template: object) => whatsappPayload("919876543210", { type: "template", text: "x", raw: { template } });

  test("a body-only template matches Meta's documented shape", () => {
    assert.deepEqual(send({ name: "order_update", language: "en_US", params: ["Asha", "A-1042"] }), {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919876543210",
      type: "template",
      template: {
        name: "order_update",
        language: { code: "en_US" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "A-1042" }] }],
      },
    });
  });

  test("a template with no variables sends no components", () => {
    const p = send({ name: "hello_world", language: "en_US", params: [] }) as { template: Record<string, unknown> };
    assert.equal("components" in p.template, false);
  });

  test("header, body and a link button, in Meta's order, with the link value URL-encoded", () => {
    const p = send({ name: "t", language: "en_US", params: ["Asha"], header: "Order", buttons: [{ index: 1, value: "A 10/42" }] }) as { template: { components: unknown[] } };
    assert.deepEqual(p.template.components, [
      { type: "header", parameters: [{ type: "text", text: "Order" }] },
      { type: "body", parameters: [{ type: "text", text: "Asha" }] },
      { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "A%2010%2F42" }] },
    ]);
  });

  test("an empty value is sent as a dash, never as an empty string Meta would reject", () => {
    const p = send({ name: "t", language: "en_US", params: [""], header: "" }) as { template: { components: { parameters: { text: string }[] }[] } };
    assert.deepEqual(p.template.components.map((c) => c.parameters[0].text), ["-", "-"]);
  });
});

describe("templateInputs", () => {
  test("reads variables and which buttons need a value", () => {
    assert.deepEqual(
      templateInputs([
        { type: "HEADER", format: "TEXT", text: "Hi {{1}}" },
        { type: "BODY", text: "Order {{1}} for {{2}}" },
        { type: "FOOTER", text: "bye" },
        { type: "BUTTONS", buttons: [{ type: "PHONE_NUMBER" }, { type: "URL", url: "https://x.co/{{1}}" }, { type: "URL", url: "https://x.co" }, { type: "QUICK_REPLY" }] },
      ]),
      { headerVariable: true, bodyCount: 2, urlButtonIndexes: [1], unsupported: [] },
    );
  });

  test("flags what a flow can't send yet", () => {
    const r = templateInputs([{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "x" }, { type: "BUTTONS", buttons: [{ type: "COPY_CODE" }] }, { type: "CAROUSEL" }]);
    assert.deepEqual(r.unsupported, ["image header", "copy_code button", "carousel"]);
  });
});

describe("template step in the flow format", () => {
  const node = { id: "t", type: "template", position: { x: 0, y: 0 }, data: {} } as const;
  const graph = (data: object): FlowGraph =>
    flowGraphSchema.parse({
      version: 1,
      nodes: [{ id: "s", type: "start", position: { x: 0, y: 0 }, data: {} }, { ...node, data }],
      edges: [{ id: "e1", source: "s", sourceHandle: "next", target: "t" }],
    });

  test("fills in defaults", () => {
    const n = graph({}).nodes[1];
    assert.deepEqual(n.type === "template" && n.data, { name: "", language: "", params: [], header: "", buttonParams: [] });
  });

  test("exposes Sent and Not sent outputs; edges on them survive cleaning, a stale 'next' doesn't", () => {
    const g = graph({ name: "a", language: "en_US" });
    assert.deepEqual(outputHandles(g.nodes[1]), ["sent", "failed"]);
    const wired: FlowGraph = {
      ...g,
      nodes: [...g.nodes, { id: "m", type: "delay", position: { x: 0, y: 0 }, data: { amount: 1, unit: "days" } }],
      edges: [...g.edges, { id: "e2", source: "t", sourceHandle: "sent", target: "m" }, { id: "e3", source: "t", sourceHandle: "failed", target: "m" }, { id: "e4", source: "t", sourceHandle: "next", target: "m" }],
    };
    assert.deepEqual(cleanEdges(wired).edges.map((e) => e.id), ["e1", "e2", "e3"]);
  });

  test("publishing needs a template chosen", () => {
    assert.deepEqual(validateForPublish(graph({})), ["A template step has no template selected."]);
    assert.deepEqual(validateForPublish(graph({ name: "a", language: "en_US" })), []);
  });
});

describe("template step at run time", { skip: !dbReady && "test database unavailable" }, () => {
  type SentBody = { type?: string; template: { name: string; language: { code: string }; components: unknown[] } };
  let sent: { url: string; body: SentBody }[];
  let metaStatus = 200;
  beforeEach(async () => {
    await resetDb();
    sent = [];
    metaStatus = 200;
    mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as SentBody });
      return new Response(JSON.stringify(metaStatus === 200 ? { messages: [{ id: "wamid.1" }] } : { error: { message: "Template param count mismatch", code: 132000 } }), {
        status: metaStatus,
        headers: { "content-type": "application/json" },
      });
    });
  });
  afterEach(() => mock.restoreAll());

  const pos = { x: 0, y: 0 };
  async function setup(opts: { status?: string; components?: unknown[]; channelType?: "whatsapp" | "webchat" } = {}) {
    const { wl } = await makeWhitelabel();
    const created = await makeWorkspace(wl.id);
    const workspace = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, created.id)))[0];
    const [channel] = await db
      .insert(schema.channels)
      .values({ workspaceId: workspace.id, type: "whatsapp", name: "WA", externalId: "phone-1", config: { wabaId: "W1" }, secrets: encryptAll({ accessToken: "tok" }) })
      .returning();
    const components = opts.components ?? [{ type: "BODY", text: "Hi {{1}}, your order {{2}} shipped." }];
    await db.insert(schema.whatsappTemplates).values({ channelId: channel.id, name: "order_update", language: "en_US", status: opts.status ?? "APPROVED", body: "Hi {{1}}, your order {{2}} shipped.", paramCount: 2, components });
    const onWhatsApp = (opts.channelType ?? "whatsapp") === "whatsapp";
    const contact = await makeContact(workspace.id, { channelId: onWhatsApp ? channel.id : null, channelType: opts.channelType ?? "whatsapp", name: "Asha", fields: { order: "A-1042" } });
    const conversation = await conversationFor(contact);
    return { workspace, channel, contact, conversation };
  }

  async function runFlow(s: Awaited<ReturnType<typeof setup>>, data: object) {
    const graph = flowGraphSchema.parse({
      version: 1,
      nodes: [
        { id: "s", type: "start", position: pos, data: {} },
        { id: "t", type: "template", position: pos, data },
        { id: "ok", type: "message", position: pos, data: { blocks: [{ type: "text", text: "SENT-PATH" }], buttons: [] } },
        { id: "bad", type: "message", position: pos, data: { blocks: [{ type: "text", text: "FAILED-PATH" }], buttons: [] } },
      ],
      edges: [
        { id: "e0", source: "s", sourceHandle: "next", target: "t" },
        { id: "e1", source: "t", sourceHandle: "sent", target: "ok" },
        { id: "e2", source: "t", sourceHandle: "failed", target: "bad" },
      ],
    });
    const [flow] = await db.insert(schema.flows).values({ workspaceId: s.workspace.id, name: "F", draft: graph, published: graph, publishedVersion: 1 }).returning();
    await startFlowById({ workspace: s.workspace, contact: s.contact, conversation: s.conversation, flowId: flow.id });
    const out = await db.select().from(schema.messages).where(eq(schema.messages.conversationId, s.conversation.id)).orderBy(asc(schema.messages.id));
    return out.map((m) => ({ type: m.content.type, text: m.content.text, status: m.status }));
  }
  /** Template messages that reached Meta (the Not sent path's own text message is not one). */
  const templatesSent = () => sent.filter((c) => c.body?.type === "template");
  const step = { name: "order_update", language: "en_US", params: ["{{name}}", "{{order}}"] };

  test("sends the template with the contact's values, then follows Sent", async () => {
    const s = await setup();
    const msgs = await runFlow(s, step);
    assert.equal(sent[0].url.includes("/phone-1/messages"), true);
    assert.deepEqual(sent[0].body.template, {
      name: "order_update",
      language: { code: "en_US" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "A-1042" }] }],
    });
    assert.deepEqual(msgs.map((m) => m.text), ["Hi Asha, your order A-1042 shipped.", "SENT-PATH"]);
    assert.equal(msgs[0].type, "template");
  });

  test("a template that isn't approved is not sent: Not sent path, with a note for the team", async () => {
    const s = await setup({ status: "PENDING" });
    const msgs = await runFlow(s, step);
    assert.equal(templatesSent().length, 0);
    assert.deepEqual(msgs.map((m) => m.text), ["Template not sent: Template \"order_update\" is pending, not approved.", "FAILED-PATH"]);
  });

  test("a contact on another channel takes the Not sent path without calling Meta", async () => {
    const s = await setup({ channelType: "webchat" });
    const msgs = await runFlow(s, step);
    assert.equal(templatesSent().length, 0);
    assert.equal(msgs.at(-1)?.text, "FAILED-PATH");
  });

  test("if Meta refuses the send, the Not sent path runs and the message is marked failed", async () => {
    const s = await setup();
    metaStatus = 400;
    const msgs = await runFlow(s, step);
    assert.equal(msgs[0].status, "failed");
    assert.equal(msgs.at(-1)?.text, "FAILED-PATH");
  });

  test("a template Meta can't be sent from a flow yet (image header) is refused up front", async () => {
    const s = await setup({ components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Hi {{1}}, {{2}}" }] });
    const msgs = await runFlow(s, step);
    assert.equal(templatesSent().length, 0);
    assert.match(msgs[0].text!, /can't be sent yet \(image header\)/);
  });

  test("fills a header variable and a link button value", async () => {
    const s = await setup({
      components: [
        { type: "HEADER", format: "TEXT", text: "Order {{1}}" },
        { type: "BODY", text: "Hi {{1}}, your order {{2}} shipped." },
        { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Stop" }, { type: "URL", text: "Track", url: "https://x.co/t/{{1}}" }] },
      ],
    });
    await runFlow(s, { ...step, header: "{{order}}", buttonParams: ["{{order}}"] });
    assert.deepEqual(sent[0].body.template.components, [
      { type: "header", parameters: [{ type: "text", text: "A-1042" }] },
      { type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "A-1042" }] },
      { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "A-1042" }] },
    ]);
  });

  test("publishing checks the template exists and is approved on one of the account's numbers", async () => {
    const s = await setup({ status: "PENDING" });
    const g = (name: string) => ({ nodes: [{ type: "template", data: { name, language: "en_US" } }] });
    assert.match((await templateProblems(s.workspace.id, g("order_update")))[0], /isn't approved yet/);
    assert.match((await templateProblems(s.workspace.id, g("nope")))[0], /isn't on any of your WhatsApp numbers/);
    await db.update(schema.whatsappTemplates).set({ status: "APPROVED" });
    assert.deepEqual(await templateProblems(s.workspace.id, g("order_update")), []);
    assert.deepEqual(await templateProblems(s.workspace.id, { nodes: [{ type: "message" }] }), []);
  });
});
