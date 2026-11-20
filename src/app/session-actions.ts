"use server";

import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, destroySession, getAdminRecord, getSession, hasAdminPermission, requireSession } from "@/lib/auth";

/** Reseller admin signs in as one of their users ("Become admin" / support access). */
export async function impersonateUser(formData: FormData) {
  const session = await requireSession();
  if (session.impersonatorUserId) redirect("/app"); // no nested impersonation
  const admin = await getAdminRecord(session);
  if (!hasAdminPermission(admin, "users")) redirect("/app");

  const targetId = Number(formData.get("userId"));
  const [target] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, targetId), eq(schema.users.whitelabelId, session.whitelabel.id)))
    .limit(1);
  if (!target || target.blocked || target.id === session.user.id) redirect("/admin/users");

  // Only super admins may sign in as another admin.
  const [targetAdmin] = await db
    .select()
    .from(schema.whitelabelAdmins)
    .where(and(eq(schema.whitelabelAdmins.whitelabelId, session.whitelabel.id), eq(schema.whitelabelAdmins.userId, target.id)))
    .limit(1);
  if (targetAdmin && !admin!.superAdmin) redirect("/admin/users");

  await destroySession();
  await createSession(target.id, session.user.id);
  redirect("/app");
}

export async function stopImpersonating() {
  const session = await getSession();
  if (!session?.impersonatorUserId) redirect("/app");
  const [original] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, session.impersonatorUserId), eq(schema.users.whitelabelId, session.whitelabel.id)))
    .limit(1);
  await destroySession();
  if (!original || original.blocked) redirect("/login");
  await createSession(original.id);
  redirect("/admin/users");
}
