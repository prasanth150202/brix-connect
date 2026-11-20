import type { Instrumentation } from "next";

/** Runs once when a Next.js server instance starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "production") {
    const { assertProductionEnv } = await import("./lib/env");
    assertProductionEnv();
  }
  if (process.env.DISABLE_WORKER === "1") return;
  const { startWorker } = await import("./lib/worker");
  startWorker();
}

/** One JSON line per server error, easy to ship to any log collector. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string };
  console.error(
    JSON.stringify({
      level: "error",
      at: new Date().toISOString(),
      message: e?.message ?? String(err),
      digest: e?.digest,
      stack: e?.stack?.split("\n").slice(0, 8).join("\n"),
      method: request.method,
      path: request.path,
      route: context.routePath,
      type: context.routeType,
    }),
  );
};
