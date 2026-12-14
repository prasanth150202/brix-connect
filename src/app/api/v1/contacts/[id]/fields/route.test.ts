import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiCall } from "@/test/api-client";
import { dbReady, makeContact, makeWhitelabel, makeWorkspace, resetDb } from "@/test/factories";
import { GET } from "./route";
import { DELETE, GET as GET_ONE, PUT } from "./[name]/route";

describe("contact fields API", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  async function setup() {
    const { wl } = await makeWhitelabel();
    const a = await makeWorkspace(wl.id);
    const b = await makeWorkspace(wl.id);
    const contact = await makeContact(a.id, { fields: { city: "Pune" } });
    return { a, b, contact, id: String(contact.id) };
  }

  test("lists a contact's custom field values", async () => {
    const { a, id } = await setup();
    const res = await apiCall(GET, a.apiKey, { params: { id } });
    assert.deepEqual((await res.json()).data, { city: "Pune" });
  });

  test("reads one value, and 404s for a field the contact has no value for", async () => {
    const { a, id } = await setup();
    const hit = await apiCall(GET_ONE, a.apiKey, { params: { id, name: "city" } });
    assert.deepEqual((await hit.json()).data, { name: "city", value: "Pune" });
    assert.equal((await apiCall(GET_ONE, a.apiKey, { params: { id, name: "plan" } })).status, 404);
  });

  test("sets a value, creating the field definition on first use", async () => {
    const { a, contact, id } = await setup();
    const res = await apiCall(PUT, a.apiKey, { method: "PUT", params: { id, name: "plan" }, body: { value: "pro" } });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data, { name: "plan", value: "pro" });
    const [row] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contact.id));
    assert.equal((row.fields as Record<string, unknown>).plan, "pro");
    assert.equal((await db.select().from(schema.customFields).where(eq(schema.customFields.name, "plan"))).length, 1);
  });

  test("accepts numbers and booleans as values and stores them as text", async () => {
    const { a, id } = await setup();
    const res = await apiCall(PUT, a.apiKey, { method: "PUT", params: { id, name: "seats" }, body: { value: 5 } });
    assert.deepEqual((await res.json()).data, { name: "seats", value: "5" });
  });

  test("removes a value", async () => {
    const { a, contact, id } = await setup();
    assert.equal((await apiCall(DELETE, a.apiKey, { method: "DELETE", params: { id, name: "city" } })).status, 204);
    const [row] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contact.id));
    assert.deepEqual(row.fields, {});
  });

  test("built-in attributes are not custom fields", async () => {
    const { a, id } = await setup();
    const res = await apiCall(PUT, a.apiKey, { method: "PUT", params: { id, name: "email" }, body: { value: "x@y.co" } });
    assert.equal(res.status, 400);
  });

  test("another account cannot touch this contact's fields", async () => {
    const { b, id } = await setup();
    assert.equal((await apiCall(GET, b.apiKey, { params: { id } })).status, 404);
    assert.equal((await apiCall(PUT, b.apiKey, { method: "PUT", params: { id, name: "city" }, body: { value: "x" } })).status, 404);
    assert.equal((await apiCall(DELETE, b.apiKey, { method: "DELETE", params: { id, name: "city" } })).status, 404);
  });
});
