import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { secretOf } from "./crypto";
import { fetchMetaProfile } from "./channels/meta";
import { telegramAnswerCallback } from "./channels/telegram";
import type { NormalizedEvent } from "./channels/types";
import { handleInbound } from "./engine";
import { emit } from "./automations";
import { handleComment } from "./comments";
import { conversationFor } from "./messages";
import { claimNext, markDone, markFailed, onWake, releaseStale, type QueuedEvent } from "./queue";
import { claimJob, failJob, finishJob, onJobWake, releaseStaleJobs } from "./jobs";
import { jobHandlers } from "./job-handlers";
import { beat } from "./heartbeat";
import { sql } from "drizzle-orm";
import { publish } from "./realtime";

const CONCURRENCY = 4;
const JOB_CONCURRENCY = 2;
const IDLE_POLL_MS = 3000;

const globalForWorker = globalThis as unknown as { brixWorker?: boolean };

/** Start background processing of webhook events (once per server process). */
export function startWorker() {
  if (globalForWorker.brixWorker) return;
  globalForWorker.brixWorker = true;

  let wake: (() => void) | null = null;
  void onWake(() => wake?.()).catch((e) => console.error("[worker] listen failed", e));
  const idle = () =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, IDLE_POLL_MS);
      wake = () => {
        clearTimeout(t);
        resolve();
      };
    });

  setInterval(() => void releaseStale().catch(() => {}), 60_000).unref();

  const loop = async () => {
    for (;;) {
      try {
        beat();
        const event = await claimNext();
        if (!event) {
          await idle();
          continue;
        }
        try {
          await processEvent(event);
          await markDone(event.id);
        } catch (e) {
          console.error(`[worker] event ${event.id} failed`, e);
          await markFailed(event, e instanceof Error ? e.message : String(e));
        }
      } catch (e) {
        console.error("[worker] loop error", e);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  for (let i = 0; i < CONCURRENCY; i++) void loop();

  /* Scheduled jobs: waits, broadcasts, sequence steps. */
  let wakeJobs: (() => void) | null = null;
  void onJobWake(() => wakeJobs?.()).catch((e) => console.error("[worker] job listen failed", e));
  const idleJobs = () =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, IDLE_POLL_MS);
      wakeJobs = () => {
        clearTimeout(t);
        resolve();
      };
    });
  setInterval(() => void releaseStaleJobs().catch(() => {}), 60_000).unref();

  const jobLoop = async () => {
    for (;;) {
      try {
        const job = await claimJob();
        if (!job) {
          await idleJobs();
          continue;
        }
        const handler = jobHandlers[job.type];
        try {
          if (!handler) throw new Error(`No handler for job type ${job.type}`);
          await handler(job.payload, job);
          await finishJob(job.id);
        } catch (e) {
          console.error(`[worker] job ${job.id} (${job.type}) failed`, e);
          await failJob(job, e instanceof Error ? e.message : String(e));
        }
      } catch (e) {
        console.error("[worker] job loop error", e);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  for (let i = 0; i < JOB_CONCURRENCY; i++) void jobLoop();

  // Hourly housekeeping; the advisory lock makes it run on one server at a time.
  const housekeeping = () =>
    db
      .transaction(async (tx) => {
        const [{ got }] = await tx.execute<{ got: boolean }>(sql`select pg_try_advisory_xact_lock(424242) as got`);
        if (!got) return;
        await tx.execute(sql`delete from inbound_events where status in ('done', 'failed') and created_at < now() - interval '14 days'`);
        await tx.execute(sql`delete from jobs where status in ('done', 'cancelled') and created_at < now() - interval '14 days'`);
        await tx.execute(sql`delete from jobs where status = 'failed' and created_at < now() - interval '30 days'`);
        await tx.execute(sql`delete from login_codes where created_at < now() - interval '1 day'`);
        await tx.execute(sql`delete from sessions where expires_at < now()`);
        await tx.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
      })
      .catch((e) => console.error("[worker] housekeeping failed", e));
  setTimeout(() => void housekeeping(), 60_000).unref();
  setInterval(() => void housekeeping(), 3_600_000).unref();
  console.log(`[worker] started (${CONCURRENCY} event loops, ${JOB_CONCURRENCY} job loops)`);
}

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

export async function processEvent(event: QueuedEvent) {
  const [row] = await db
    .select({ channel: schema.channels, workspace: schema.workspaces })
    .from(schema.channels)
    .innerJoin(schema.workspaces, eq(schema.channels.workspaceId, schema.workspaces.id))
    .where(and(eq(schema.channels.id, event.channelId), isNull(schema.workspaces.deletedAt)));
  if (!row || !row.channel.active) return; // channel removed since the webhook arrived

  const p = event.payload;
  if (p.kind === "status") return applyStatus(row.workspace.id, p);
  if (p.kind === "comment") return handleComment(row.channel, row.workspace, p);
  return handleMessage(row.channel, row.workspace, p);
}

async function applyStatus(workspaceId: number, p: Extract<NormalizedEvent, { kind: "status" }>) {
  const msgs = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.channelMessageId, p.providerMessageId)));
  for (const m of msgs) {
    // Webhooks can arrive out of order; never move a status backwards.
    if ((STATUS_RANK[m.status] ?? 0) >= STATUS_RANK[p.status] && p.status !== "failed") continue;
    await db
      .update(schema.messages)
      .set({ status: p.status, error: p.error ?? m.error })
      .where(eq(schema.messages.id, m.id));
    await publish(workspaceId, { type: "message", conversationId: m.conversationId, messageId: m.id });
  }
}

async function handleMessage(
  channel: typeof schema.channels.$inferSelect,
  workspace: typeof schema.workspaces.$inferSelect,
  p: Extract<NormalizedEvent, { kind: "message" }>,
) {
  // A retried event whose message was already recorded must not run the bot twice.
  const [seen] = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.workspaceId, workspace.id),
        eq(schema.messages.direction, "in"),
        eq(schema.messages.channelMessageId, p.providerMessageId),
      ),
    )
    .limit(1);
  if (seen) return;

  if (p.callbackQueryId && channel.type === "telegram") {
    void telegramAnswerCallback(secretOf(channel, "botToken"), p.callbackQueryId);
  }

  let [contact] = await db
    .select()
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.workspaceId, workspace.id),
        eq(schema.contacts.channelType, channel.type),
        eq(schema.contacts.externalId, p.externalId),
      ),
    );
  if (!contact) {
    let name = p.profileName ?? "";
    if (!name && (channel.type === "messenger" || channel.type === "instagram")) {
      name = (await fetchMetaProfile(channel.type, p.externalId, secretOf(channel, "pageAccessToken"))) ?? "";
    }
    [contact] = await db
      .insert(schema.contacts)
      .values({
        workspaceId: workspace.id,
        channelId: channel.id,
        channelType: channel.type,
        externalId: p.externalId,
        name: name || "Unknown",
        phone: p.phone ?? null,
      })
      .onConflictDoNothing()
      .returning();
    if (contact) await emit(workspace.id, "contact_created", contact.id);
    contact ??= (
      await db
        .select()
        .from(schema.contacts)
        .where(
          and(
            eq(schema.contacts.workspaceId, workspace.id),
            eq(schema.contacts.channelType, channel.type),
            eq(schema.contacts.externalId, p.externalId),
          ),
        )
    )[0];
  } else if (p.profileName && (!contact.name || contact.name === "Unknown")) {
    [contact] = await db.update(schema.contacts).set({ name: p.profileName }).where(eq(schema.contacts.id, contact.id)).returning();
  }

  const conversation = await conversationFor(contact);
  const [prior] = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .where(and(eq(schema.messages.conversationId, conversation.id), inArray(schema.messages.direction, ["in"])))
    .limit(1);

  await handleInbound({
    workspace,
    contact,
    conversation,
    isNewContact: !prior,
    channelMessageId: p.providerMessageId,
    input: p.input,
    ref: p.ref,
    // Instagram story replies/mentions start the flow configured on the channel.
    startFlowId: p.trigger
      ? Number((p.trigger === "story_reply" ? channel.config.storyReplyFlowId : channel.config.storyMentionFlowId) ?? 0) || undefined
      : undefined,
  });
}
