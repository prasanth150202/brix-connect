import assert from "node:assert/strict";
import { test } from "node:test";
import { startLoops, type WorkSource } from "./work-loop";

type Item = { id: number; boom?: boolean };

function fake(items: Item[]) {
  const log = { done: [] as number[], failed: [] as [number, string][], processed: [] as number[], stale: 0 };
  let wake: () => void = () => {};
  const queue = [...items];
  const src: WorkSource<Item> = {
    name: "fake",
    concurrency: 2,
    claim: async () => queue.shift() ?? null,
    process: async (i) => {
      log.processed.push(i.id);
      if (i.boom) throw new Error("boom");
    },
    done: async (i) => void log.done.push(i.id),
    fail: async (i, e) => void log.failed.push([i.id, e]),
    describe: (i) => `item ${i.id}`,
    releaseStale: async () => void log.stale++,
    listen: async (w) => void (wake = w),
  };
  return { src, log, push: (i: Item) => (queue.push(i), wake()) };
}
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(cond(), "condition not reached");
};
const quiet = () => {
  const orig = console.error;
  console.error = () => {};
  return () => void (console.error = orig);
};

test("processes every item and marks it done", async () => {
  const f = fake([{ id: 1 }, { id: 2 }, { id: 3 }]);
  const loops = startLoops(f.src, { idleMs: 5000 });
  await until(() => f.log.done.length === 3);
  loops.stop();
  assert.deepEqual([...f.log.done].sort(), [1, 2, 3]);
});

test("a failing item is reported to fail() and does not stop the loop", async () => {
  const restore = quiet();
  const f = fake([{ id: 1, boom: true }, { id: 2 }]);
  const loops = startLoops(f.src, { idleMs: 5000 });
  await until(() => f.log.done.includes(2) && f.log.failed.length === 1);
  loops.stop();
  restore();
  assert.deepEqual(f.log.failed, [[1, "boom"]]);
  assert.deepEqual(f.log.done, [2]);
});

test("a wake notification ends the idle sleep immediately", async () => {
  const f = fake([]);
  const loops = startLoops(f.src, { idleMs: 60_000 }); // would sleep a minute without a wake
  await new Promise((r) => setTimeout(r, 30));
  f.push({ id: 7 });
  await until(() => f.log.done.includes(7));
  loops.stop();
});

test("a throwing claim is survived and retried", async () => {
  const restore = quiet();
  const f = fake([{ id: 1 }]);
  let calls = 0;
  const realClaim = f.src.claim;
  f.src.claim = async () => {
    if (calls++ === 0) throw new Error("db down");
    return realClaim();
  };
  const loops = startLoops(f.src, { idleMs: 5000, errorDelayMs: 10 });
  await until(() => f.log.done.includes(1));
  loops.stop();
  restore();
});
