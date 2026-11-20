/** Last time a worker loop made progress, for /api/health. Per server process. */
const g = globalThis as unknown as { brixHeartbeat?: number };
export const beat = () => {
  g.brixHeartbeat = Date.now();
};
export const workerHeartbeat = () => g.brixHeartbeat ?? null;
