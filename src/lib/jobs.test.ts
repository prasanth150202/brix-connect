import assert from "node:assert/strict";
import { test } from "node:test";
import { PermanentJobError, retryDelay } from "./jobs";

test("jobs keep their old schedule: 20s, 40s, 80s, 160s, then give up", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => retryDelay("anything", n)), [20, 40, 80, 160, null]);
});

test("webhook deliveries are retried over hours, not minutes", () => {
  const delays = [1, 2, 3, 4, 5, 6].map((n) => retryDelay("webhook.deliver", n));
  assert.deepEqual(delays, [60, 300, 1800, 7200, 21600, null]);
  const totalHours = (delays.filter((d): d is number => d !== null).reduce((a, b) => a + b, 0)) / 3600;
  assert.ok(totalHours > 8, `${totalHours.toFixed(1)}h`);
});

test("a permanent error is recognisable", () => {
  assert.ok(new PermanentJobError("x") instanceof Error);
});

import { beforeEach, describe } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { dbReady, resetDb } from "@/test/factories";
import { failJob } from "./jobs";

describe("failJob", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);
  const make = async (type: string, attempts: number) => {
    const [job] = await db.insert(schema.jobs).values({ type, payload: {}, status: "processing", attempts }).returning();
    return job;
  };
  const reload = async (id: number) => (await db.select().from(schema.jobs).where(eq(schema.jobs.id, id)))[0];

  test("schedules a retry later and keeps the job pending", async () => {
    const job = await make("webhook.deliver", 1);
    await failJob(job, "Endpoint answered 500", new Error("x"));
    const after = await reload(job.id);
    assert.equal(after.status, "pending");
    assert.ok(after.runAt.getTime() > Date.now() + 50_000, "about a minute out");
  });

  test("gives up after the last attempt", async () => {
    const job = await make("webhook.deliver", 6);
    await failJob(job, "still down");
    assert.equal((await reload(job.id)).status, "failed");
  });

  test("a permanent error fails the job at once", async () => {
    const job = await make("webhook.deliver", 1);
    await failJob(job, "Endpoint answered 404", new PermanentJobError("404"));
    assert.equal((await reload(job.id)).status, "failed");
  });
});
