"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, normalizeEmail, requireWorkspace } from "@/lib/auth";
import { assertWithinLimit, LimitError } from "@/lib/billing/entitlements";
import { sendMail } from "@/lib/mail";

export type TeamState = { error?: string; saved?: string } | undefined;
const ROLES = ["admin", "agent", "viewer"] as const;

export async function inviteMember(wsId: string, _: TeamState, form: FormData): Promise<TeamState> {
  const { workspace, role, session } = await requireWorkspace(wsId);
  if (!canManage(role)) return { error: "Only owners and admins can invite people." };
  const parsed = z
    .object({ email: z.email(), role: z.enum(ROLES) })
    .safeParse({ email: String(form.get("email") ?? "").trim(), role: form.get("role") });
  if (!parsed.success) return { error: "Enter a valid email and role." };
  const email = normalizeEmail(parsed.data.email);

  let [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, workspace.whitelabelId), eq(schema.users.email, email)));
  if (user) {
    const [existing] = await db
      .select()
      .from(schema.workspaceMembers)
      .where(and(eq(schema.workspaceMembers.workspaceId, workspace.id), eq(schema.workspaceMembers.userId, user.id)));
    if (existing) return { error: "That person is already on the team." };
    if (user.blocked) return { error: "That user has been blocked by the platform." };
  }
  try {
    await assertWithinLimit(workspace, "members");
  } catch (e) {
    if (e instanceof LimitError) return { error: e.message };
    throw e;
  }
  user ??= (await db.insert(schema.users).values({ whitelabelId: workspace.whitelabelId, email }).returning())[0];
  await db.insert(schema.workspaceMembers).values({ workspaceId: workspace.id, userId: user.id, role: parsed.data.role }).onConflictDoNothing();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}`;
  await sendMail(session.whitelabel, {
    to: email,
    subject: `You've been added to ${workspace.name} on ${session.whitelabel.name}`,
    text: `${session.user.name || session.user.email} added you to the "${workspace.name}" bot account.\n\nLog in with this email address at ${origin}/login`,
  });
  revalidatePath(`/app/${workspace.id}/team`);
  return { saved: `Added ${email}. They can log in with that email.` };
}

export async function changeRole(wsId: string, userId: number, newRole: string) {
  const { workspace, role, session } = await requireWorkspace(wsId);
  if (!canManage(role) || userId === session.user.id) return;
  const r = z.enum(ROLES).safeParse(newRole);
  if (!r.success) return;
  await db
    .update(schema.workspaceMembers)
    .set({ role: r.data })
    // The owner's role can't be changed here.
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspace.id),
        eq(schema.workspaceMembers.userId, userId),
        ne(schema.workspaceMembers.role, "owner"),
      ),
    );
  revalidatePath(`/app/${workspace.id}/team`);
}

export async function removeMember(wsId: string, userId: number) {
  const { workspace, role, session } = await requireWorkspace(wsId);
  if (!canManage(role) || userId === session.user.id) return;
  await db
    .delete(schema.workspaceMembers)
    .where(and(eq(schema.workspaceMembers.workspaceId, workspace.id), eq(schema.workspaceMembers.userId, userId), ne(schema.workspaceMembers.role, "owner")));
  // Unassign their conversations so nothing is stuck with someone who left.
  await db
    .update(schema.conversations)
    .set({ assignedUserId: null })
    .where(and(eq(schema.conversations.workspaceId, workspace.id), eq(schema.conversations.assignedUserId, userId)));
  revalidatePath(`/app/${workspace.id}/team`);
}
