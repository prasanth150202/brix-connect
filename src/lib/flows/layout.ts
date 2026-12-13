/** Left-to-right layout for the flow canvas ("Tidy up"). Pure so it can be tested without the canvas. */
export const NODE_WIDTH = 256;
export const COLUMN_GAP = 96;
export const ROW_GAP = 40;

type Box = { id: string; height: number };
type Link = { source: string; target: string };

/**
 * Returns a position for every node: each step sits one column to the right of the first step that
 * leads to it, branches keep the order of their outputs, and a step is lined up with its parent
 * unless that would overlap a neighbour. Steps nothing reaches go in a final column.
 */
export function tidyLayout(nodes: Box[], links: Link[], startId: string): Map<string, { x: number; y: number }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>();
  for (const l of links) {
    if (!byId.has(l.source) || !byId.has(l.target)) continue;
    out.set(l.source, [...(out.get(l.source) ?? []), l.target]);
  }

  // Breadth-first from the start gives each step a column and a parent (the first to reach it).
  const column = new Map<string, number>();
  const parent = new Map<string, string>();
  const order: string[] = [];
  if (byId.has(startId)) {
    column.set(startId, 0);
    const queue = [startId];
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const t of out.get(id) ?? []) {
        if (column.has(t)) continue;
        column.set(t, column.get(id)! + 1);
        parent.set(t, id);
        queue.push(t);
      }
    }
  }
  const lastColumn = Math.max(-1, ...column.values());
  for (const n of nodes) {
    if (column.has(n.id)) continue;
    column.set(n.id, lastColumn + 1);
    order.push(n.id);
  }

  const columns = new Map<number, string[]>();
  for (const id of order) columns.set(column.get(id)!, [...(columns.get(column.get(id)!) ?? []), id]);

  const pos = new Map<string, { x: number; y: number }>();
  for (const col of [...columns.keys()].sort((a, b) => a - b)) {
    let nextFree = -Infinity;
    for (const id of columns.get(col)!) {
      const wanted = parent.has(id) ? pos.get(parent.get(id)!)!.y : 0;
      const y = Math.max(wanted, nextFree);
      pos.set(id, { x: col * (NODE_WIDTH + COLUMN_GAP), y });
      nextFree = y + byId.get(id)!.height + ROW_GAP;
    }
  }
  return pos;
}
