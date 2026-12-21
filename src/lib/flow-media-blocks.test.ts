import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { metaPayloads } from "@/lib/channels/meta";
import { telegramRequest } from "@/lib/channels/telegram";
import { whatsappPayload } from "@/lib/channels/whatsapp";
import { startFlowById } from "@/lib/engine";
import { flowGraphSchema, validateForPublish, type FlowGraph } from "@/lib/flows/types";
import { conversationFor, type MessageContent } from "@/lib/messages";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";

const to = "919876543210";
const buttons = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, title: `Option ${i + 1}` }));

describe("WhatsApp media and list payloads", () => {
  test("video, document and audio use WhatsApp's own message types", () => {
    const wa = (c: MessageContent) => whatsappPayload(to, c);
    assert.deepEqual(wa({ type: "video", url: "https://x.co/a.mp4", caption: "Demo" }), { messaging_product: "whatsapp", recipient_type: "individual", to, type: "video", video: { link: "https://x.co/a.mp4", caption: "Demo" } });
    assert.deepEqual(wa({ type: "file", url: "https://x.co/a.pdf" }), { messaging_product: "whatsapp", recipient_type: "individual", to, type: "document", document: { link: "https://x.co/a.pdf" } });
    assert.deepEqual(wa({ type: "audio", url: "https://x.co/a.mp3", caption: "ignored" }), { messaging_product: "whatsapp", recipient_type: "individual", to, type: "audio", audio: { link: "https://x.co/a.mp3" } });
  });

  test("a video with buttons becomes a button message with a video header", () => {
    const p = whatsappPayload(to, { type: "video", url: "https://x.co/a.mp4", caption: "Pick", buttons: buttons(2) }) as { interactive: { header: unknown; action: { buttons: unknown[] } } };
    assert.deepEqual(p.interactive.header, { type: "video", video: { link: "https://x.co/a.mp4" } });
    assert.equal(p.interactive.action.buttons.length, 2);
  });

  test("three buttons stay reply buttons; four or more become a list with 24-character rows", () => {
    const three = whatsappPayload(to, { type: "text", text: "Pick", buttons: buttons(3) }) as { interactive: { type: string } };
    assert.equal(three.interactive.type, "button");
    const long = buttons(10).map((b, i) => (i === 0 ? { ...b, title: "A title that is far too long" } : b));
    const list = whatsappPayload(to, { type: "text", text: "Pick", buttons: long }) as { interactive: { type: string; action: { button: string; sections: { rows: { id: string; title: string }[] }[] } } };
    assert.equal(list.interactive.type, "list");
    assert.equal(list.interactive.action.button, "Choose");
    const rows = list.interactive.action.sections[0].rows;
    assert.equal(rows.length, 10);
    assert.equal(rows[0].id, "b0");
    assert.equal(rows[0].title, "A title that is far too…"); // 24 characters including the ellipsis
    assert.deepEqual(rows.slice(1, 3).map((r) => r.id), ["b1", "b2"]);
  });
});

describe("other channels", () => {
  test("Messenger sends video, audio and files as attachments", () => {
    const [v] = metaPayloads("messenger", "u1", { type: "video", url: "https://x.co/a.mp4" });
    assert.deepEqual((v as { message: unknown }).message, { attachment: { type: "video", payload: { url: "https://x.co/a.mp4", is_reusable: true } } });
    const [f] = metaPayloads("messenger", "u1", { type: "file", url: "https://x.co/a.pdf" });
    assert.equal((f as { message: { attachment: { type: string } } }).message.attachment.type, "file");
  });

  test("Telegram uses sendVideo, sendAudio and sendDocument and keeps the link", () => {
    assert.deepEqual(telegramRequest("7", { type: "video", url: "https://x.co/a.mp4", caption: "Hi" }), { method: "sendVideo", body: { chat_id: "7", video: "https://x.co/a.mp4", caption: "Hi" } });
    assert.equal(telegramRequest("7", { type: "audio", url: "https://x.co/a.mp3" })?.method, "sendAudio");
    assert.equal(telegramRequest("7", { type: "file", url: "https://x.co/a.pdf" })?.method, "sendDocument");
  });
});

describe("flow format", () => {
  const graph = (data: object) =>
    flowGraphSchema.parse({ version: 1, nodes: [{ id: "s", type: "start", position: { x: 0, y: 0 }, data: {} }, { id: "m", type: "message", position: { x: 0, y: 0 }, data }], edges: [{ id: "e", source: "s", sourceHandle: "next", target: "m" }] });

  test("accepts the new blocks and up to 10 buttons, rejects 11", () => {
    graph({ blocks: [{ type: "video", url: "https://x.co/a.mp4" }, { type: "document", url: "https://x.co/a.pdf", caption: "Brochure" }, { type: "audio", url: "https://x.co/a.mp3" }], buttons: buttons(10) });
    assert.throws(() => graph({ blocks: [{ type: "text", text: "x" }], buttons: buttons(11) }));
  });

  test("publishing needs an https link on every media block", () => {
    assert.deepEqual(validateForPublish(graph({ blocks: [{ type: "video", url: "https://x.co/a.mp4" }] })), []);
    for (const url of ["", "http://x.co/a.mp4", "ftp://x.co/a.mp4"]) {
      assert.deepEqual(validateForPublish(graph({ blocks: [{ type: "audio", url }] })), ["Image, video, document and audio blocks need an https:// link."]);
    }
  });
});

describe("running a message with media", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function run(data: object) {
    const { wl } = await makeWhitelabel();
    const created = await makeWorkspace(wl.id);
    const workspace = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, created.id)))[0];
    const contact = await makeContact(workspace.id, { channelType: "webchat" });
    const conversation = await conversationFor(contact);
    const pos = { x: 0, y: 0 };
    const g: FlowGraph = flowGraphSchema.parse({
      version: 1,
      nodes: [{ id: "s", type: "start", position: pos, data: {} }, { id: "m", type: "message", position: pos, data }],
      edges: [{ id: "e", source: "s", sourceHandle: "next", target: "m" }],
    });
    const [flow] = await db.insert(schema.flows).values({ workspaceId: workspace.id, name: "F", draft: g, published: g, publishedVersion: 1 }).returning();
    await startFlowById({ workspace, contact, conversation, flowId: flow.id });
    const rows = await db.select().from(schema.messages).where(eq(schema.messages.conversationId, conversation.id)).orderBy(asc(schema.messages.id));
    return rows.map((m) => m.content);
  }

  test("video, document and audio blocks go out as those message types, and the last media block carries up to 3 buttons", async () => {
    const out = await run({ blocks: [{ type: "audio", url: "https://x.co/a.mp3" }, { type: "document", url: "https://x.co/a.pdf", caption: "Hi {{name}}" }, { type: "video", url: "https://x.co/a.mp4" }], buttons: buttons(2) });
    assert.deepEqual(out.map((c) => c.type), ["audio", "file", "video"]);
    assert.equal(out[1].caption, "Hi Test");
    assert.equal(out[0].buttons, undefined);
    assert.equal(out[2].buttons?.length, 2);
  });

  test("buttons can't ride on audio: they get their own 'Choose an option' line", async () => {
    const out = await run({ blocks: [{ type: "audio", url: "https://x.co/a.mp3" }], buttons: buttons(2) });
    assert.deepEqual(out.map((c) => c.type), ["audio", "text"]);
    assert.equal(out[0].buttons, undefined);
    assert.equal(out[1].text, "Choose an option:");
    assert.equal(out[1].buttons?.length, 2);
  });

  test("a list (4+ buttons) after media is separated from it; after text it stays on that text", async () => {
    const afterMedia = await run({ blocks: [{ type: "image", url: "https://x.co/a.jpg" }], buttons: buttons(5) });
    assert.deepEqual(afterMedia.map((c) => c.type), ["image", "text"]);
    assert.equal(afterMedia[0].buttons, undefined);
    assert.equal(afterMedia[1].buttons?.length, 5);
    await resetDb();
    const afterText = await run({ blocks: [{ type: "text", text: "Pick one" }], buttons: buttons(5) });
    assert.deepEqual(afterText.map((c) => c.type), ["text"]);
    assert.equal(afterText[0].buttons?.length, 5);
  });
});
