import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { ALL_FEATURES } from "@/lib/billing/plan-features";
import { importContacts, parseCsv } from "./contact-import";
import { tagNames } from "./contacts";

describe("parseCsv", () => {
  test("reads quoted cells, escaped quotes, embedded commas and newlines", () => {
    const { header, rows } = parseCsv('name,note\n"Doe, Jane","said ""hi""\nthen left"\nBob,plain\n');
    assert.deepEqual(header, ["name", "note"]);
    assert.deepEqual(rows, [
      ["Doe, Jane", 'said "hi"\nthen left'],
      ["Bob", "plain"],
    ]);
  });

  test("detects semicolons and tabs, drops a BOM and blank lines, handles CRLF", () => {
    assert.deepEqual(parseCsv("﻿name;phone\r\nAnn;+1 555 0100\r\n\r\n").rows, [["Ann", "+1 555 0100"]]);
    assert.deepEqual(parseCsv("name\tphone\nAnn\t123").header, ["name", "phone"]);
  });
});

describe("importContacts", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  async function account(contactLimit: number | null = null) {
    const { wl } = await makeWhitelabel();
    const [plan] = await db
      .insert(schema.plans)
      .values({ whitelabelId: wl.id, name: "P", isDefault: true, limits: { contacts: contactLimit, channels: null, members: null }, features: ALL_FEATURES })
      .returning();
    const ws = await makeWorkspace(wl.id, { planId: plan.id, subscriptionStatus: "active" });
    await db.insert(schema.channels).values({ workspaceId: ws.id, type: "whatsapp", name: "WA", externalId: `wa-${ws.id}` });
    return ws;
  }

  test("creates contacts with tags and custom fields, then updates on a re-import", async () => {
    const ws = await account();
    const csv = "name,phone,email,tags,city\nAnn,+91 98765 43210,ann@example.com,vip;lead,Pune\nBob,919876543211,,,";
    const first = await importContacts(ws, { text: csv, channel: "whatsapp", tags: ["imported"] });
    assert.deepEqual([first.created, first.updated, first.skipped], [2, 0, 0]);

    const ann = (await db.select().from(schema.contacts).where(eq(schema.contacts.externalId, "919876543210")))[0];
    assert.equal(ann.name, "Ann");
    assert.equal(ann.email, "ann@example.com");
    assert.equal(ann.phone, "+919876543210");
    assert.equal(ann.fields.city, "Pune");
    assert.deepEqual((await tagNames(ann.id)).sort(), ["imported", "lead", "vip"]);

    const again = await importContacts(ws, { text: "name,phone\nAnn Smith,919876543210", channel: "whatsapp" });
    assert.deepEqual([again.created, again.updated], [0, 1]);
    assert.equal((await db.select().from(schema.contacts).where(eq(schema.contacts.workspaceId, ws.id))).length, 2);
  });

  test("skips bad rows with the line number and reason, and keeps the good ones", async () => {
    const ws = await account();
    const r = await importContacts(ws, { text: "name,phone,email\nOk,919876543210,\nNoPhone,,\nBadMail,919876543211,not-an-email\nShort,123,", channel: "whatsapp" });
    assert.equal(r.created, 1);
    assert.equal(r.skipped, 3);
    assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5]);
    assert.match(r.errors[1].message, /email/i);
  });

  test("stops at the plan's contact limit and reports the rest as skipped", async () => {
    const ws = await account(1);
    const r = await importContacts(ws, { text: "phone\n919876543210\n919876543211\n919876543212", channel: "whatsapp" });
    assert.equal(r.created, 1);
    assert.equal(r.skipped, 2);
    assert.match(r.errors[0].message, /allows 1 contact.*remaining 2 rows/);
  });

  test("needs a phone column for WhatsApp and an id column for other channels", async () => {
    const ws = await account();
    await assert.rejects(importContacts(ws, { text: "name\nAnn", channel: "whatsapp" }), /phone/i);
    await assert.rejects(importContacts(ws, { text: "name\nAnn", channel: "telegram" }), /id/i);
  });

  test("refuses a file with no rows and one with too many", async () => {
    const ws = await account();
    await assert.rejects(importContacts(ws, { text: "phone\n", channel: "whatsapp" }), /no rows/i);
    const big = "phone\n" + Array.from({ length: 2001 }, (_, i) => String(919000000000 + i)).join("\n");
    await assert.rejects(importContacts(ws, { text: big, channel: "whatsapp" }), /2,?000/);
  });
});
