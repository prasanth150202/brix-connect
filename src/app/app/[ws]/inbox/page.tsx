import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth";
import { inboxOptions, listConversations } from "@/lib/inbox";
import { Inbox } from "./inbox";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ c?: string }> }) {
  const { ws } = await params;
  const focus = Number((await searchParams).c) || null;
  const { workspace, session, role } = await requireWorkspace(ws);
  const [conversations, options] = await Promise.all([
    listConversations(workspace.id, "open", session.user.id),
    inboxOptions(workspace.id),
  ]);
  return (
    <Inbox
      wsId={String(workspace.id)}
      timezone={workspace.timezone}
      currentUserId={session.user.id}
      readOnly={role === "viewer"}
      initialConversations={conversations}
      initialSelected={focus}
      members={options.members}
      flows={options.flows}
    />
  );
}
