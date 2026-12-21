import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { encryptAll } from "./crypto";
import { applyTemplateStatusUpdates, deleteTemplate, editTemplate, effectOfEvent, parseTemplateStatusWebhook, submitTemplate, syncChannelTemplates } from "./wa-templates";
import type { TemplateSpec } from "./wa-template-spec";

/** A webhook body shaped like Meta's documentation. */
const webhook = (value: Record<string, unknown>, over: { id?: string; time?: number; field?: string } = {}) => ({
  object: "whatsapp_business_account",
  entry: [{ id: over.id ?? "WABA1", time: over.time ?? 1_800_000_000, changes: [{ field: over.field ?? "message_template_status_update", value }] }],
});

describe("parseTemplateStatusWebhook", () => {
  test("reads an approval", () => {
    const [u] = parseTemplateStatusWebhook(
      webhook({ event: "APPROVED", message_template_id: 1689556908129, message_template_name: "order_update", message_template_language: "en-US", reason: "NONE" }),
    );
    assert.deepEqual(u, {
      wabaId: "WABA1",
      name: "order_update",
      language: "en_US",
      event: "APPROVED",
      reason: null,
      metaId: "1689556908129",
      category: null,
      at: new Date(1_800_000_000_000),
    });
  });

  test("reads a rejection with Meta's reason and advice", () => {
    const [u] = parseTemplateStatusWebhook(
      webhook({ event: "REJECTED", message_template_name: "promo", message_template_language: "en_US", reason: "INVALID_FORMAT", rejection_info: { recommendation: "Remove the emoji" } }),
    );
    assert.equal(u.reason, "Meta says the template's format is invalid. Remove the emoji");
  });

  test("ignores other fields, other objects and incomplete events", () => {
    assert.deepEqual(parseTemplateStatusWebhook(webhook({ event: "APPROVED", message_template_name: "x", message_template_language: "en" }, { field: "messages" })), []);
    assert.deepEqual(parseTemplateStatusWebhook({ object: "page", entry: [] }), []);
    assert.deepEqual(parseTemplateStatusWebhook(webhook({ message_template_name: "x", message_template_language: "en" })), []);
    assert.deepEqual(parseTemplateStatusWebhook(null), []);
  });

  test("effects of each event", () => {
    assert.deepEqual(effectOfEvent("APPROVED"), { kind: "set", status: "APPROVED" });
    assert.deepEqual(effectOfEvent("REINSTATED"), { kind: "set", status: "APPROVED" });
    assert.deepEqual(effectOfEvent("PAUSED"), { kind: "set", status: "PAUSED" });
    assert.deepEqual(effectOfEvent("DELETED"), { kind: "delete" });
    assert.deepEqual(effectOfEvent("FLAGGED"), { kind: "keep" });
  });
});

describe("whatsapp templates", { skip: !dbReady && "test database unavailable" }, () => {
  type Call = { method: string; url: string; body: unknown };
  let calls: Call[];
  let respond: (c: Call) => { status?: number; json: unknown };

  beforeEach(async () => {
    await resetDb();
    calls = [];
    respond = () => ({ json: {} });
    mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
      const c: Call = { method: init?.method ?? "GET", url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const r = respond(c);
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => mock.restoreAll());

  async function setup(wabaId = "WABA1", phones = 1) {
    const { wl } = await makeWhitelabel();
    const workspace = await makeWorkspace(wl.id);
    const channels = [];
    for (let i = 0; i < phones; i++) {
      const [c] = await db
        .insert(schema.channels)
        .values({ workspaceId: workspace.id, type: "whatsapp", name: `WA${i}`, externalId: `phone-${workspace.id}-${i}`, config: { wabaId }, secrets: encryptAll({ accessToken: "tok" }) })
        .returning();
      channels.push(c);
    }
    return { workspace, channels };
  }
  const tpl = (channelId: number, over: Partial<typeof schema.whatsappTemplates.$inferInsert> = {}) =>
    db
      .insert(schema.whatsappTemplates)
      .values({ channelId, name: "order_update", language: "en_US", status: "PENDING", body: "Hi {{1}}", paramCount: 1, metaId: "111", ...over })
      .returning()
      .then((r) => r[0]);
  const rowsOf = (channelId: number) => db.select().from(schema.whatsappTemplates).where(eq(schema.whatsappTemplates.channelId, channelId));
  const upd = (event: string, extra: Record<string, unknown> = {}, over: Partial<ReturnType<typeof base>> = {}) => ({ ...base(event), ...extra, ...over });
  const base = (event: string) => ({ wabaId: "WABA1", name: "order_update", language: "en_US", event, reason: null as string | null, metaId: null as string | null, category: null as string | null, at: new Date("2027-01-01T00:00:00Z") });

  describe("status updates", () => {
    test("an approval makes the template sendable and clears any reason", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { status: "REJECTED", reason: "old" });
      assert.equal(await applyTemplateStatusUpdates([upd("APPROVED")]), 1);
      const [row] = await rowsOf(channels[0].id);
      assert.equal(row.status, "APPROVED");
      assert.equal(row.reason, null);
    });

    test("a rejection records Meta's reason", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id);
      await applyTemplateStatusUpdates([upd("REJECTED", { reason: "Meta says the content is promotional" })]);
      const [row] = await rowsOf(channels[0].id);
      assert.deepEqual([row.status, row.reason], ["REJECTED", "Meta says the content is promotional"]);
    });

    test("a late, older event cannot overwrite a newer status", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { status: "APPROVED", statusAt: new Date("2027-02-01T00:00:00Z") });
      assert.equal(await applyTemplateStatusUpdates([upd("REJECTED")]), 0);
      assert.equal((await rowsOf(channels[0].id))[0].status, "APPROVED");
    });

    test("applies to every number on the business account, and only that account", async () => {
      const a = await setup("WABA1", 2);
      const b = await setup("WABA2");
      for (const c of [...a.channels, ...b.channels]) await tpl(c.id);
      await applyTemplateStatusUpdates([upd("APPROVED")]);
      assert.deepEqual((await Promise.all(a.channels.map((c) => rowsOf(c.id)))).map((r) => r[0].status), ["APPROVED", "APPROVED"]);
      assert.equal((await rowsOf(b.channels[0].id))[0].status, "PENDING");
    });

    test("matches the right language only", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { language: "en_US" });
      await tpl(channels[0].id, { language: "hi" });
      await applyTemplateStatusUpdates([upd("APPROVED", {}, { language: "hi" })]);
      const rows = await rowsOf(channels[0].id);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.language, r.status])), { en_US: "PENDING", hi: "APPROVED" });
    });

    test("DELETED removes it, FLAGGED changes nothing, unknown templates are ignored", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { status: "APPROVED" });
      assert.equal(await applyTemplateStatusUpdates([upd("FLAGGED")]), 0);
      assert.equal(await applyTemplateStatusUpdates([upd("APPROVED", {}, { name: "nope" })]), 0);
      assert.equal(await applyTemplateStatusUpdates([upd("DELETED")]), 1);
      assert.equal((await rowsOf(channels[0].id)).length, 0);
    });
  });

  describe("sync", () => {
    const meta = (name: string, status = "APPROVED", id = `id-${name}`) => ({
      id,
      name,
      language: "en_US",
      status,
      category: "UTILITY",
      components: [{ type: "BODY", text: `Hello {{1}} from ${name}` }],
    });

    test("loads every page, stores body and variable count, drops ones deleted at Meta", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { name: "gone_template" });
      respond = (c) =>
        c.url.includes("after=CUR1")
          ? { json: { data: [meta("second")] } }
          : { json: { data: [meta("first")], paging: { cursors: { after: "CUR1" }, next: "https://graph.facebook.com/never-followed" } } };
      const r = await syncChannelTemplates(channels[0]);
      assert.deepEqual(r, { ok: true, count: 2, removed: 1 });
      const rows = await rowsOf(channels[0].id);
      assert.deepEqual(rows.map((x) => x.name).sort(), ["first", "second"]);
      assert.equal(rows[0].paramCount, 1);
      assert.equal(rows.find((x) => x.name === "first")?.metaId, "id-first");
      // We only ever call the Graph API host, never a URL taken from the response.
      assert.ok(calls.every((c) => c.url.startsWith("https://graph.facebook.com/v")));
      assert.ok(calls.every((c) => !c.url.includes("never-followed")));
    });

    test("a failed sync changes nothing, including the stale-template cleanup", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { name: "keep_me" });
      respond = () => ({ status: 400, json: { error: { message: "Invalid token", code: 190 } } });
      const r = await syncChannelTemplates(channels[0]);
      assert.equal(r.ok, false);
      assert.match((r as { error: string }).error, /Invalid token/);
      assert.equal((await rowsOf(channels[0].id)).length, 1);
    });

    test("keeps a rejection reason while the status is unchanged", async () => {
      const { channels } = await setup();
      await tpl(channels[0].id, { name: "promo", status: "REJECTED", reason: "Meta says the content is promotional" });
      respond = () => ({ json: { data: [meta("promo", "REJECTED")] } });
      await syncChannelTemplates(channels[0]);
      assert.equal((await rowsOf(channels[0].id))[0].reason, "Meta says the content is promotional");
      respond = () => ({ json: { data: [meta("promo", "APPROVED")] } });
      await syncChannelTemplates(channels[0]);
      assert.equal((await rowsOf(channels[0].id))[0].reason, null);
    });
  });

  describe("submit, edit, delete", () => {
    const spec: TemplateSpec = { name: "order_update", language: "en_US", category: "UTILITY", body: "Hi {{1}}, order shipped.", bodyExamples: ["Asha"], buttons: [] };

    test("an invalid template never reaches Meta", async () => {
      const { channels } = await setup();
      const r = await submitTemplate(channels[0], { ...spec, name: "Bad Name" });
      assert.equal(r.ok, false);
      assert.equal(calls.length, 0);
    });

    test("submits exactly what Meta documents and remembers it as pending", async () => {
      const { channels } = await setup();
      respond = () => ({ json: { id: "999", status: "PENDING", category: "UTILITY" } });
      const r = await submitTemplate(channels[0], spec);
      assert.deepEqual(r, { ok: true, status: "PENDING" });
      assert.equal(calls.length, 1);
      assert.equal(calls[0].method, "POST");
      assert.match(calls[0].url, /\/WABA1\/message_templates$/);
      assert.deepEqual(calls[0].body, {
        name: "order_update",
        language: "en_US",
        category: "UTILITY",
        components: [{ type: "BODY", text: "Hi {{1}}, order shipped.", example: { body_text: [["Asha"]] } }],
      });
      const [row] = await rowsOf(channels[0].id);
      assert.deepEqual([row.status, row.metaId, row.paramCount, row.body], ["PENDING", "999", 1, "Hi {{1}}, order shipped."]);
    });

    test("Meta's refusal is shown and nothing is saved", async () => {
      const { channels } = await setup();
      respond = () => ({ status: 400, json: { error: { message: "Template name already exists", code: 100, error_user_msg: "A template with this name and language already exists." } } });
      const r = await submitTemplate(channels[0], spec);
      assert.equal(r.ok, false);
      assert.match((r as { error: string }).error, /already exists/);
      assert.equal((await rowsOf(channels[0].id)).length, 0);
    });

    test("edit replaces the components and waits for review again", async () => {
      const { channels } = await setup();
      const row = await tpl(channels[0].id, { status: "REJECTED", metaId: "555" });
      respond = () => ({ json: { success: true } });
      const r = await editTemplate(channels[0], row, { ...spec, body: "Hello {{1}}!" });
      assert.deepEqual(r, { ok: true, status: "PENDING" });
      assert.match(calls[0].url, /\/555$/);
      assert.deepEqual((calls[0].body as { components: unknown[] }).components, [{ type: "BODY", text: "Hello {{1}}!", example: { body_text: [["Asha"]] } }]);
      assert.equal((await rowsOf(channels[0].id))[0].status, "PENDING");
    });

    test("edit and delete need Meta's id, so they ask for a sync first", async () => {
      const { channels } = await setup();
      const row = await tpl(channels[0].id, { metaId: null });
      assert.equal((await editTemplate(channels[0], row, spec)).ok, false);
      assert.equal((await deleteTemplate(channels[0], row)).ok, false);
      assert.equal(calls.length, 0);
    });

    test("delete removes one language at Meta, then on every number of that account", async () => {
      const { channels } = await setup("WABA1", 2);
      const row = await tpl(channels[0].id, { metaId: "777" });
      await tpl(channels[1].id, { metaId: "777" });
      await tpl(channels[0].id, { language: "hi", metaId: "778" });
      respond = () => ({ json: { success: true } });
      assert.deepEqual(await deleteTemplate(channels[0], row), { ok: true });
      assert.equal(calls[0].method, "DELETE");
      const u = new URL(calls[0].url);
      assert.equal(u.searchParams.get("hsm_id"), "777");
      assert.equal(u.searchParams.get("name"), "order_update");
      assert.equal((await rowsOf(channels[1].id)).length, 0);
      assert.deepEqual((await rowsOf(channels[0].id)).map((r) => r.language), ["hi"]);
    });

    test("if Meta refuses to delete, we keep the template", async () => {
      const { channels } = await setup();
      const row = await tpl(channels[0].id, { metaId: "777" });
      respond = () => ({ status: 403, json: { error: { message: "Insufficient permissions", code: 200 } } });
      const r = await deleteTemplate(channels[0], row);
      assert.equal(r.ok, false);
      assert.equal((await rowsOf(channels[0].id)).length, 1);
    });
  });
});
