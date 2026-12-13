/**
 * The claim → process → done/fail → idle-until-woken loop that drives both the inbound
 * event queue and the scheduled-job queue. Each queue supplies a `WorkSource`; this module
 * owns everything else: concurrency, waking sleeping loops, stale-lock release, and
 * keeping one failed item or database hiccup from stopping a loop.
 */
export type WorkSource<T> = {
  name: string;
  concurrency: number;
  /** Claim one runnable item, or null if there is none. */
  claim(): Promise<T | null>;
  /** Do the work. Throwing marks the item failed (and retried by `fail`). */
  process(item: T): Promise<void>;
  done(item: T): Promise<void>;
  /** `cause` is what was thrown, so a queue can tell permanent failures from retryable ones. */
  fail(item: T, error: string, cause: unknown): Promise<void>;
  /** For log lines, e.g. "event 12". */
  describe(item: T): string;
  /** Return items stuck in "processing" to the queue. */
  releaseStale(): Promise<void>;
  /** Subscribe `wake` to new-work notifications. */
  listen(wake: () => void): Promise<unknown>;
  /** Called at the top of every iteration (liveness heartbeat). */
  tick?: () => void;
};

export type LoopOptions = { idleMs?: number; errorDelayMs?: number; staleEveryMs?: number };

export function startLoops<T>(src: WorkSource<T>, opts: LoopOptions = {}): { stop(): void } {
  const idleMs = opts.idleMs ?? 3000;
  const errorDelayMs = opts.errorDelayMs ?? 2000;
  let stopped = false;

  // Every sleeping loop is woken by a notification; they race to claim and losers sleep again.
  const sleepers = new Set<() => void>();
  const wakeAll = () => sleepers.forEach((w) => w());
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(done, ms);
      function done() {
        clearTimeout(t);
        sleepers.delete(done);
        resolve();
      }
      sleepers.add(done);
    });

  void src.listen(wakeAll).catch((e) => console.error(`[worker] ${src.name} listen failed`, e));
  const staleTimer = setInterval(() => void src.releaseStale().catch(() => {}), opts.staleEveryMs ?? 60_000);
  staleTimer.unref();

  const loop = async () => {
    while (!stopped) {
      try {
        src.tick?.();
        const item = await src.claim();
        if (!item) {
          await sleep(idleMs);
          continue;
        }
        try {
          await src.process(item);
          await src.done(item);
        } catch (e) {
          console.error(`[worker] ${src.describe(item)} failed`, e);
          await src.fail(item, e instanceof Error ? e.message : String(e), e);
        }
      } catch (e) {
        console.error(`[worker] ${src.name} loop error`, e);
        await new Promise((r) => setTimeout(r, errorDelayMs));
      }
    }
  };
  for (let i = 0; i < src.concurrency; i++) void loop();

  return {
    stop() {
      stopped = true;
      clearInterval(staleTimer);
      wakeAll();
    },
  };
}
