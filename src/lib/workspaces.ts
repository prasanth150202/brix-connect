import "server-only";
import { randomBytes } from "node:crypto";
import { db, schema } from "@/db";
import { emptyFlowGraph } from "@/lib/flows/types";
import { initialBilling } from "@/lib/billing/entitlements";

export function newApiKey() {
  return randomBytes(18).toString("base64url");
}


/** Create a bot account with its owner, a webchat channel and a starter flow. */
export async function createWorkspace(opts: {
  whitelabelId: number;
  ownerUserId: number;
  name: string;
  timezone?: string;
}) {
  const billing = await initialBilling(opts.whitelabelId);
  return db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(schema.workspaces)
      .values({
        ...billing,
        whitelabelId: opts.whitelabelId,
        name: opts.name,
        timezone: opts.timezone ?? "UTC",
        apiKey: newApiKey(),
        createdByUserId: opts.ownerUserId,
      })
      .returning();
    await tx.insert(schema.workspaceMembers).values({ workspaceId: ws.id, userId: opts.ownerUserId, role: "owner" });
    await tx.insert(schema.channels).values({
      workspaceId: ws.id,
      type: "webchat",
      name: "Website chat",
      externalId: `wc_${randomBytes(12).toString("base64url")}`,
      config: { greeting: "Hi! How can we help?" },
    });
    await tx.insert(schema.flows).values({ workspaceId: ws.id, name: "Welcome", draft: emptyFlowGraph() });
    return ws;
  });
}
