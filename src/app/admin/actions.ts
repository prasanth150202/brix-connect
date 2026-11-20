"use server";

import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { normalizeEmail, requireAdmin } from "@/lib/auth";
import { isHexColor, safeUrl } from "@/lib/brand";

export type FormState = { error?: string; saved?: boolean } | undefined;

/* ---------------- Bot accounts ---------------- */

async function adminWorkspace(id: number) {
  const { session } = await requireAdmin("workspaces");
  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.id, id), eq(schema.workspaces.whitelabelId, session.whitelabel.id)))
    .limit(1);
  return ws ?? null;
}

export async function toggleWorkspaceActive(id: number) {
  const ws = await adminWorkspace(id);
  if (!ws) return;
  const active = !ws.active;
  await db
    .update(schema.workspaces)
    .set({ active, status: active ? "active" : "deactivated" })
    .where(eq(schema.workspaces.id, ws.id));
  revalidatePath("/admin/workspaces");
}

export async function adminDeleteWorkspace(id: number) {
  const ws = await adminWorkspace(id);
  if (!ws) return;
  await db.update(schema.workspaces).set({ deletedAt: new Date() }).where(eq(schema.workspaces.id, ws.id));
  revalidatePath("/admin/workspaces");
}

/* ---------------- Users ---------------- */

export async function toggleUserBlocked(userId: number) {
  const { session, admin } = await requireAdmin("users");
  if (userId === session.user.id) return;
  const [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), eq(schema.users.whitelabelId, session.whitelabel.id)))
    .limit(1);
  if (!user) return;
  const [isAdmin] = await db
    .select()
    .from(schema.whitelabelAdmins)
    .where(and(eq(schema.whitelabelAdmins.whitelabelId, session.whitelabel.id), eq(schema.whitelabelAdmins.userId, user.id)))
    .limit(1);
  if (isAdmin && !admin.superAdmin) return;

  const blocked = !user.blocked;
  await db.update(schema.users).set({ blocked }).where(eq(schema.users.id, user.id));
  if (blocked) await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
  revalidatePath("/admin/users");
}

/* ---------------- White-label settings ---------------- */

const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .transform((v) => v || null)
  .refine((v) => v === null || safeUrl(v) !== null, "Links must start with https://");

const wlSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  logoUrl: optionalUrl,
  faviconUrl: optionalUrl,
  termsUrl: optionalUrl,
  privacyUrl: optionalUrl,
  primary: z.string().refine(isHexColor, "Primary color must be a hex color"),
  accent: z.string().refine(isHexColor, "Accent color must be a hex color"),
  link: z.string().refine(isHexColor, "Link color must be a hex color"),
  signupEnabled: z.boolean(),
  onlyAdminsCreateWorkspaces: z.boolean(),
  templateStoreEnabled: z.boolean(),
  signupChannels: z.array(z.enum(schema.channelType.enumValues)),
});

export async function updateWhitelabel(_: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAdmin("settings");
  const parsed = wlSchema.safeParse({
    name: form.get("name"),
    logoUrl: form.get("logoUrl") ?? "",
    faviconUrl: form.get("faviconUrl") ?? "",
    termsUrl: form.get("termsUrl") ?? "",
    privacyUrl: form.get("privacyUrl") ?? "",
    primary: form.get("primary"),
    accent: form.get("accent"),
    link: form.get("link"),
    signupEnabled: form.get("signupEnabled") === "on",
    onlyAdminsCreateWorkspaces: form.get("onlyAdminsCreateWorkspaces") === "on",
    templateStoreEnabled: form.get("templateStoreEnabled") === "on",
    signupChannels: form.getAll("signupChannels"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  await db
    .update(schema.whitelabels)
    .set({
      name: d.name,
      logoUrl: d.logoUrl,
      faviconUrl: d.faviconUrl,
      termsUrl: d.termsUrl,
      privacyUrl: d.privacyUrl,
      colors: { primary: d.primary, accent: d.accent, link: d.link },
      signupEnabled: d.signupEnabled,
      onlyAdminsCreateWorkspaces: d.onlyAdminsCreateWorkspaces,
      templateStoreEnabled: d.templateStoreEnabled,
      signupChannels: d.signupChannels,
    })
    .where(eq(schema.whitelabels.id, session.whitelabel.id));
  revalidatePath("/", "layout");
  return { saved: true };
}

const HOST = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/;

export async function addDomain(_: FormState, form: FormData): Promise<FormState> {
  const { session, admin } = await requireAdmin("settings");
  if (!admin.superAdmin) return { error: "Only super admins can change domains." };
  const host = String(form.get("host") ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (!HOST.test(host)) return { error: "Enter a host name like app.yourbrand.com" };
  const inserted = await db
    .insert(schema.domains)
    .values({ host, whitelabelId: session.whitelabel.id, verifyToken: randomBytes(16).toString("hex") })
    .onConflictDoNothing()
    .returning();
  if (inserted.length === 0) return { error: "That domain is already in use." };
  revalidatePath("/admin/settings");
  return { saved: true };
}

/** Check the domain's TXT record and mark it verified. */
export async function verifyDomain(host: string): Promise<{ ok: boolean; message: string }> {
  const { session, admin } = await requireAdmin("settings");
  if (!admin.superAdmin) return { ok: false, message: "Only super admins can verify domains." };
  const [d] = await db
    .select()
    .from(schema.domains)
    .where(and(eq(schema.domains.host, host), eq(schema.domains.whitelabelId, session.whitelabel.id)));
  if (!d) return { ok: false, message: "Domain not found." };
  if (d.verifiedAt) return { ok: true, message: "Already verified." };
  let records: string[] = [];
  try {
    records = (await resolveTxt(`_brix-verify.${host}`)).map((chunks) => chunks.join(""));
  } catch {
    return { ok: false, message: `No TXT record found at _brix-verify.${host} yet. DNS changes can take a while to appear.` };
  }
  if (!records.includes(`brix-verify=${d.verifyToken}`)) {
    return { ok: false, message: `The TXT record at _brix-verify.${host} doesn't match. Expected brix-verify=${d.verifyToken}` };
  }
  await db.update(schema.domains).set({ verifiedAt: new Date() }).where(eq(schema.domains.host, host));
  revalidatePath("/admin/settings");
  return { ok: true, message: "Verified. HTTPS is set up automatically on the first visit." };
}

export async function removeDomain(host: string) {
  const { session, admin } = await requireAdmin("settings");
  if (!admin.superAdmin) return;
  const remaining = await db.select().from(schema.domains).where(eq(schema.domains.whitelabelId, session.whitelabel.id));
  const target = remaining.find((d) => d.host === host);
  // Never lock the reseller out of their only working domain.
  if (target?.verifiedAt && remaining.filter((d) => d.verifiedAt).length <= 1) return;
  await db
    .delete(schema.domains)
    .where(and(eq(schema.domains.host, host), eq(schema.domains.whitelabelId, session.whitelabel.id)));
  revalidatePath("/admin/settings");
}

/* ---------------- Admins ---------------- */

const PERMS = ["settings", "workspaces", "users", "analytics", "billing"] as const;

export async function addAdmin(_: FormState, form: FormData): Promise<FormState> {
  const { session, admin } = await requireAdmin();
  if (!admin.superAdmin) return { error: "Only super admins can manage admins." };
  const email = z.email().safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { error: "Enter a valid email address." };
  const normalized = normalizeEmail(email.data);

  let [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, session.whitelabel.id), eq(schema.users.email, normalized)))
    .limit(1);
  if (!user) {
    [user] = await db.insert(schema.users).values({ whitelabelId: session.whitelabel.id, email: normalized }).returning();
  }

  const superAdmin = form.get("superAdmin") === "on";
  const permissions = Object.fromEntries(PERMS.map((p) => [p, superAdmin || form.get(p) === "on"])) as schema.AdminPermissions;
  await db
    .insert(schema.whitelabelAdmins)
    .values({ whitelabelId: session.whitelabel.id, userId: user.id, superAdmin, permissions })
    .onConflictDoUpdate({
      target: [schema.whitelabelAdmins.whitelabelId, schema.whitelabelAdmins.userId],
      set: { superAdmin, permissions },
    });
  revalidatePath("/admin/admins");
  return { saved: true };
}

export async function removeAdmin(userId: number) {
  const { session, admin } = await requireAdmin();
  if (!admin.superAdmin || userId === session.user.id) return;
  await db
    .delete(schema.whitelabelAdmins)
    .where(and(eq(schema.whitelabelAdmins.whitelabelId, session.whitelabel.id), eq(schema.whitelabelAdmins.userId, userId)));
  revalidatePath("/admin/admins");
}
