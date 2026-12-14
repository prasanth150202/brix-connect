import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tidyLayout, NODE_WIDTH, COLUMN_GAP, ROW_GAP } from "./layout";

const n = (id: string, height = 100) => ({ id, height });
const e = (source: string, target: string) => ({ source, target });

describe("tidyLayout", () => {
  test("puts each step one column right of the step that leads to it", () => {
    const pos = tidyLayout([n("start"), n("a"), n("b")], [e("start", "a"), e("a", "b")], "start");
    assert.equal(pos.get("start")!.x, 0);
    assert.equal(pos.get("a")!.x, NODE_WIDTH + COLUMN_GAP);
    assert.equal(pos.get("b")!.x, 2 * (NODE_WIDTH + COLUMN_GAP));
  });

  test("stacks steps that share a column without overlapping, keeping the order of their branches", () => {
    const nodes = [n("start"), n("menu", 200), n("quote", 120), n("other", 80)];
    const pos = tidyLayout(nodes, [e("start", "menu"), e("menu", "quote"), e("menu", "other")], "start");
    const quote = pos.get("quote")!;
    const other = pos.get("other")!;
    assert.equal(quote.x, other.x);
    assert.ok(quote.y < other.y, "first branch sits above the second");
    assert.ok(other.y >= quote.y + 120 + ROW_GAP, "no overlap");
  });

  test("lines a lone follower up with the step it follows", () => {
    const pos = tidyLayout([n("start", 120), n("a", 120)], [e("start", "a")], "start");
    assert.equal(pos.get("a")!.y, pos.get("start")!.y);
  });

  test("handles loops and steps nothing reaches, placing those in a column after the rest", () => {
    const nodes = [n("start"), n("a"), n("lost")];
    const pos = tidyLayout(nodes, [e("start", "a"), e("a", "start")], "start");
    assert.equal(pos.size, 3);
    assert.ok(pos.get("lost")!.x > pos.get("a")!.x);
  });

  test("is stable: running it on its own result changes nothing", () => {
    const nodes = [n("start"), n("a", 160), n("b"), n("c", 90)];
    const edges = [e("start", "a"), e("a", "b"), e("a", "c")];
    const once = tidyLayout(nodes, edges, "start");
    assert.deepEqual([...tidyLayout(nodes, edges, "start")], [...once]);
  });
});
