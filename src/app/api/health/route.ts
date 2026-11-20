import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { workerHeartbeat } from "@/lib/heartbeat";

/** Liveness/readiness for the load balancer and uptime monitoring. */
export async function GET() {
  let dbOk = false;
  let queueBacklog: number | null = null;
  try {
    const [row] = await db.execute<{ backlog: number }>(sql`
      select (select count(*)::int from inbound_events where status = 'pending' and run_after <= now() - interval '1 minute')
           + (select count(*)::int from jobs where status = 'pending' and run_at <= now() - interval '1 minute') as backlog`);
    dbOk = true;
    queueBacklog = row.backlog;
  } catch {
    dbOk = false;
  }
  const beat = workerHeartbeat();
  const workerOk = process.env.DISABLE_WORKER === "1" || (beat !== null && Date.now() - beat < 60_000);
  const ok = dbOk && workerOk;
  return NextResponse.json(
    { ok, db: dbOk, worker: process.env.DISABLE_WORKER === "1" ? "disabled" : workerOk, queue_backlog: queueBacklog },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
