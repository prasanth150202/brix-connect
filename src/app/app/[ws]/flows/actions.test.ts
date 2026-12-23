import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { emptyFlowGraph } from "@/lib/flows/types";
import { addMember, dbReady, makeUser, makeWhitelabel, makeWorkspace, resetDb, signIn } from "@/test/factories";
import { deleteFlow } from "./actions";

describe("deleteFlow", { skip: !dbReady && "test database unavailable" }, () => {
  beforeEach(resetDb);

  test("removes the account's own flow and keywords, and never another account's", async () => {
    const { wl, host } = await makeWhitelabel();
    const [mine, theirs] = [await makeWorkspace(wl.id), await makeWorkspace(wl.id)];
    const user = await makeUser(wl.id);
    await addMember(mine.id, user.id, "owner");
    await signIn(host, user.id);
    const make = async (workspaceId: number) => {
      const [f] = await db.insert(schema.flows).values({ workspaceId, name: "f", draft: emptyFlowGraph() }).returning();
      await db.insert(schema.keywordTriggers).values({ workspaceId, flowId: f.id, keywords: ["hi"], match: "exact" });
      return f.id;
    };
    const keywords = (flowId: number) => db.select().from(schema.keywordTriggers).where(eq(schema.keywordTriggers.flowId, flowId));
    const [a, b] = [await make(mine.id), await make(theirs.id)];

    await deleteFlow(String(mine.id), b);
    assert.equal((await keywords(b)).length, 1);
    await deleteFlow(String(mine.id), a);
    assert.equal((await keywords(a)).length, 0);
  });
});
