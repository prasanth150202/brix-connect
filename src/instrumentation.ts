/** Runs once when a Next.js server instance starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.DISABLE_WORKER === "1") return;
  const { startWorker } = await import("./lib/worker");
  startWorker();
}
