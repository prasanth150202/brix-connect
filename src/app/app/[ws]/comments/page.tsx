import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, Button, Card, PageHeader, Select } from "@/components/ui";
import { deleteCommentAutomation, saveStoryFlows, toggleCommentAutomation } from "./actions";
import { CommentForm } from "./form";

export const metadata: Metadata = { title: "Comment & story automations" };

export default async function CommentsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const manage = canManage(role);
  const [rules, channels, flows] = await Promise.all([
    db
      .select({ r: schema.commentAutomations, channelName: schema.channels.name, channelType: schema.channels.type })
      .from(schema.commentAutomations)
      .innerJoin(schema.channels, eq(schema.commentAutomations.channelId, schema.channels.id))
      .where(eq(schema.commentAutomations.workspaceId, workspace.id))
      .orderBy(desc(schema.commentAutomations.createdAt)),
    db
      .select()
      .from(schema.channels)
      .where(and(eq(schema.channels.workspaceId, workspace.id), eq(schema.channels.active, true), inArray(schema.channels.type, ["messenger", "instagram"]))),
    db
      .select({ id: schema.flows.id, name: schema.flows.name })
      .from(schema.flows)
      .where(and(eq(schema.flows.workspaceId, workspace.id), isNull(schema.flows.deletedAt), sql`${schema.flows.published} is not null`))
      .orderBy(asc(schema.flows.name)),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <Link href={`/app/${wsId}/tools`} className="text-sm text-muted hover:text-foreground">
        ← Tools
      </Link>
      <PageHeader
        title="Comment & story automations"
        description="Reply automatically when people comment on your Facebook or Instagram posts, and start conversations from Instagram story replies."
      />
      {channels.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            Connect a Facebook Page or Instagram account in{" "}
            <Link href={`/app/${wsId}/channels`} className="text-link hover:underline">
              Channels
            </Link>{" "}
            first.
          </p>
        </Card>
      ) : null}

      {rules.map(({ r, channelName, channelType }) => (
        <Card key={r.id} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {r.name} <Badge>{channelType === "instagram" ? "Instagram" : "Facebook"}</Badge>
            </p>
            {manage ? (
              <span className="flex items-center gap-3 text-sm">
                <form action={toggleCommentAutomation.bind(null, wsId, r.id, !r.active)}>
                  <button>{r.active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}</button>
                </form>
                <form action={deleteCommentAutomation.bind(null, wsId, r.id)}>
                  <button className="text-red-600 hover:underline">Delete</button>
                </form>
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted">
            {channelName} · {r.postId ? `post ${r.postId}` : "any post"} · {r.keywords.length ? `comments containing “${r.keywords.join("”, “")}”` : "every comment"} · triggered {r.triggered}×
          </p>
          {r.publicReplies.length ? <p className="text-sm">Public reply: {r.publicReplies.map((p) => `“${p}”`).join(" or ")}</p> : null}
          {r.privateReply ? <p className="text-sm">Private message: “{r.privateReply}”</p> : null}
        </Card>
      ))}

      {manage && channels.length ? (
        <Card>
          <h2 className="mb-4 font-semibold">New comment automation</h2>
          <CommentForm wsId={wsId} channels={channels.map((c) => ({ id: c.id, name: c.name, type: c.type }))} />
        </Card>
      ) : null}

      {channels
        .filter((c) => c.type === "instagram")
        .map((c) => (
          <Card key={c.id}>
            <h2 className="font-semibold">Instagram stories · {c.name}</h2>
            <p className="mt-1 text-sm text-muted">Start a flow when someone replies to your story or mentions you in theirs.</p>
            <form action={saveStoryFlows.bind(null, wsId, c.id)} className="mt-4 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Story reply</span>
                <Select name="storyReplyFlowId" defaultValue={String(c.config.storyReplyFlowId ?? "")} disabled={!manage}>
                  <option value="">Do nothing special</option>
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Story mention</span>
                <Select name="storyMentionFlowId" defaultValue={String(c.config.storyMentionFlowId ?? "")} disabled={!manage}>
                  <option value="">Do nothing special</option>
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              </label>
              {manage ? <Button variant="secondary">Save</Button> : null}
            </form>
          </Card>
        ))}
    </div>
  );
}
