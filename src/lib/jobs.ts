import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, pg, schema } from "@/db";

const WAKE_CHANNEL = "jobs";
const MAX_ATTEMPTS = 5;

export type Job = typeof schema.jobs.$inferSelect;

/** Schedule work for later. A job with an already-used `key` is ignored (idempotent). */
export async function schedule(job: {
  type: string;
  payload: Record<string, unknown>;
  runAt?: Date;
  workspaceId?: number;
  key?: string;
}): Promise<void> {
  const inserted = await db
    .insert(schema.jobs)
    .values({ type: job.type, payload: job.payload, runAt: job.runAt ?? new Date(), workspaceId: job.workspaceId ?? null, key: job.key ?? null })
    .onConflictDoNothing()
    .returning({ id: schema.jobs.id });
  if (inserted.length && (!job.runAt || job.runAt.getTime() <= Date.now() + 1000)) await pg.notify(WAKE_CHANNEL, "");
}

export async function claimJob(): Promise<Job | null> {
  const rows = await db.execute<{ id: number }>(sql`
    update jobs set status = 'processing', locked_at = now(), attempts = attempts + 1
    where id = (
      select id from jobs where status = 'pending' and run_at <= now()
      order by run_at, id for update skip locked limit 1
    )
    returning id`);
  const id = rows[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, Number(id)));
  return job ?? null;
}

export async function finishJob(id: number) {
  await db.update(schema.jobs).set({ status: "done", error: null }).where(eq(schema.jobs.id, id));
}

export async function failJob(job: Job, error: string) {
  const final = job.attempts >= MAX_ATTEMPTS;
  await db
    .update(schema.jobs)
    .set({
      status: final ? "failed" : "pending",
      error: error.slice(0, 1000),
      runAt: sql`now() + make_interval(secs => ${2 ** job.attempts * 10})`,
    })
    .where(eq(schema.jobs.id, job.id));
}

export async function releaseStaleJobs() {
  await db.execute(sql`update jobs set status = 'pending' where status = 'processing' and locked_at < now() - interval '15 minutes'`);
}

export async function onJobWake(fn: () => void) {
  return pg.listen(WAKE_CHANNEL, fn);
}
