import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, pg, schema } from "@/db";
import type { NormalizedEvent } from "./channels/types";

const WAKE_CHANNEL = "inbound_events";
const MAX_ATTEMPTS = 5;

export type QueuedEvent = typeof schema.inboundEvents.$inferSelect;

/** Store webhook events (duplicates ignored) and wake the worker. */
export async function enqueue(
  rows: { channelId: number; contactKey: string; providerEventId: string; payload: NormalizedEvent }[],
): Promise<number> {
  if (!rows.length) return 0;
  const inserted = await db.insert(schema.inboundEvents).values(rows).onConflictDoNothing().returning({ id: schema.inboundEvents.id });
  if (inserted.length) await pg.notify(WAKE_CHANNEL, "");
  return inserted.length;
}

/**
 * Claim the oldest runnable event whose contact has nothing earlier pending or in
 * progress, so each contact's events are handled one at a time, in order.
 */
export async function claimNext(): Promise<QueuedEvent | null> {
  const rows = await db.execute<{ id: number }>(sql`
    update inbound_events set status = 'processing', locked_at = now(), attempts = attempts + 1
    where id = (
      select e.id from inbound_events e
      where e.status = 'pending' and e.run_after <= now()
        and not exists (select 1 from inbound_events p where p.contact_key = e.contact_key and p.status = 'processing')
        and not exists (select 1 from inbound_events o where o.contact_key = e.contact_key and o.status = 'pending' and o.id < e.id)
      order by e.id
      for update skip locked
      limit 1
    )
    returning id`);
  const id = rows[0]?.id;
  if (!id) return null;
  const [event] = await db.select().from(schema.inboundEvents).where(eq(schema.inboundEvents.id, Number(id)));
  return event ?? null;
}

export async function markDone(id: number) {
  await db.update(schema.inboundEvents).set({ status: "done", error: null }).where(eq(schema.inboundEvents.id, id));
}

/** Retry with exponential backoff, then give up. */
export async function markFailed(event: QueuedEvent, error: string) {
  const final = event.attempts >= MAX_ATTEMPTS;
  await db
    .update(schema.inboundEvents)
    .set({
      status: final ? "failed" : "pending",
      error: error.slice(0, 1000),
      runAfter: sql`now() + make_interval(secs => ${2 ** event.attempts * 5})`,
    })
    .where(eq(schema.inboundEvents.id, event.id));
}

/** Events stuck in "processing" (e.g. the server restarted mid-way) go back to the queue. */
export async function releaseStale() {
  await db.execute(sql`update inbound_events set status = 'pending' where status = 'processing' and locked_at < now() - interval '5 minutes'`);
}

export async function onWake(fn: () => void) {
  return pg.listen(WAKE_CHANNEL, fn);
}
