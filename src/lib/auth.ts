import "server-only";
import { cache } from "react";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getWhitelabel, type Whitelabel } from "./tenant";
import { sendMail } from "./mail";
import { authSecret } from "./env";
import { dummyHash, verifyPassword } from "./password";

const SESSION_COOKIE = "brix_session";
const SESSION_DAYS = 30;
/** Support access is short-lived: an impersonated session ends after this long. */
const IMPERSONATION_HOURS = 4;
const CODE_TTL_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 5;
const CODE_WINDOW_MINUTES = 15;

export type User = typeof schema.users.$inferSelect;
export type AdminPermissions = schema.AdminPermissions;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const codeHash = (wlId: number, email: string, code: string) =>
  createHmac("sha256", authSecret()).update(`${wlId}:${email}:${code}`).digest("hex");

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/* ------------------------------------------------------------------ */
/* One-time login codes                                                */
/* ------------------------------------------------------------------ */

export type CodeRequestResult = { ok: true } | { ok: false; error: string };

export async function requestLoginCode(wl: Whitelabel, rawEmail: string): Promise<CodeRequestResult> {
  const email = normalizeEmail(rawEmail);

  const [existing] = await db
    .select({ id: schema.users.id, blocked: schema.users.blocked })
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, wl.id), eq(schema.users.email, email)))
    .limit(1);
  if (existing?.blocked) return { ok: false, error: "This account has been disabled." };
  if (!existing && !wl.signupEnabled) return { ok: false, error: "No account exists for this email." };

  const windowStart = new Date(Date.now() - CODE_WINDOW_MINUTES * 60_000);
  const [{ recent }] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(schema.loginCodes)
    .where(
      and(
        eq(schema.loginCodes.whitelabelId, wl.id),
        eq(schema.loginCodes.email, email),
        gt(schema.loginCodes.createdAt, windowStart),
      ),
    );
  if (recent >= MAX_CODES_PER_WINDOW) {
    return { ok: false, error: "Too many codes requested. Try again in a few minutes." };
  }

  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  await db.insert(schema.loginCodes).values({
    whitelabelId: wl.id,
    email,
    codeHash: codeHash(wl.id, email, code),
    expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
  });

  await sendMail(wl, {
    to: email,
    subject: `${code} is your ${wl.name} login code`,
    text: `Your ${wl.name} login code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.\n\nIf you didn't request this, ignore this email.`,
  });
  return { ok: true };
}

export type VerifyResult = { ok: true; isNewUser: boolean } | { ok: false; error: string };

/** Check a code, create the user on first login, and start a session. */
export async function verifyLoginCode(wl: Whitelabel, rawEmail: string, rawCode: string): Promise<VerifyResult> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.replace(/\D/g, "");
  const invalid = { ok: false as const, error: "That code is invalid or has expired." };
  if (code.length !== 6) return invalid;

  const [row] = await db
    .select()
    .from(schema.loginCodes)
    .where(
      and(
        eq(schema.loginCodes.whitelabelId, wl.id),
        eq(schema.loginCodes.email, email),
        isNull(schema.loginCodes.consumedAt),
        gt(schema.loginCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.loginCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= MAX_CODE_ATTEMPTS) return invalid;

  // Claim one of the code's attempts atomically *before* comparing. Checking `attempts` above
  // and incrementing after a wrong guess lets any number of parallel guesses all pass the check.
  const claimed = await db
    .update(schema.loginCodes)
    .set({ attempts: sql`${schema.loginCodes.attempts} + 1` })
    .where(and(eq(schema.loginCodes.id, row.id), lt(schema.loginCodes.attempts, MAX_CODE_ATTEMPTS)))
    .returning({ id: schema.loginCodes.id });
  if (claimed.length === 0) return invalid;

  const expected = Buffer.from(row.codeHash, "hex");
  const actual = Buffer.from(codeHash(wl.id, email, code), "hex");
  if (!timingSafeEqual(expected, actual)) return invalid;

  // Consume atomically so a code can't be used twice in parallel.
  const consumed = await db
    .update(schema.loginCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(schema.loginCodes.id, row.id), isNull(schema.loginCodes.consumedAt)))
    .returning({ id: schema.loginCodes.id });
  if (consumed.length === 0) return invalid;

  let [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, wl.id), eq(schema.users.email, email)))
    .limit(1);
  let isNewUser = false;
  if (!user) {
    if (!wl.signupEnabled) return { ok: false, error: "No account exists for this email." };
    [user] = await db.insert(schema.users).values({ whitelabelId: wl.id, email }).returning();
    isNewUser = true;
  }
  if (user.blocked) return { ok: false, error: "This account has been disabled." };

  await createSession(user.id);
  return { ok: true, isNewUser: isNewUser || !user.name };
}

/* ------------------------------------------------------------------ */
/* Password login                                                      */
/* ------------------------------------------------------------------ */

/**
 * Email + password sign-in. Accounts without a stored password cannot sign in this way: passwords are
 * only ever set out-of-band (scripts/set-password.mjs), never through the login form, so nobody can
 * claim an existing account by being first to "set" its password.
 */
export async function loginWithPassword(wl: Whitelabel, rawEmail: string, password: string): Promise<VerifyResult> {
  const email = normalizeEmail(rawEmail);
  const invalid = { ok: false as const, error: "Incorrect email or password." };

  const [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.whitelabelId, wl.id), eq(schema.users.email, email)))
    .limit(1);

  // Always spend one hash's worth of time, so an unknown email or a passwordless account answers
  // as slowly (and with the same message) as a wrong password.
  const stored = user?.passwordHash ?? null;
  const matches = await verifyPassword(password, stored ?? (await dummyHash()));
  if (!user || !stored || !matches) return invalid;
  if (user.blocked) return { ok: false, error: "This account has been disabled." };

  await createSession(user.id);
  return { ok: true, isNewUser: !user.name };
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export async function createSession(userId: number, impersonatorUserId?: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    Date.now() + (impersonatorUserId ? IMPERSONATION_HOURS * 3_600_000 : SESSION_DAYS * 86_400_000),
  );
  const h = await headers();
  await db.insert(schema.sessions).values({
    tokenHash: sha256(token),
    userId,
    impersonatorUserId: impersonatorUserId ?? null,
    expiresAt,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
  });
  await db
    .update(schema.users)
    .set({ sessionCount: sql`${schema.users.sessionCount} + 1`, lastActiveAt: new Date() })
    .where(eq(schema.users.id, userId));

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
  jar.delete(SESSION_COOKIE);
}

export type Session = {
  user: User;
  whitelabel: Whitelabel;
  impersonatorUserId: number | null;
};

/** The signed-in user for this request, scoped to the current white-label. */
export const getSession = cache(async (): Promise<Session | null> => {
  const wl = await getWhitelabel();
  if (!wl) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const [row] = await db
    .select({ session: schema.sessions, user: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  // A session only counts on the white-label that issued it.
  if (!row || row.user.whitelabelId !== wl.id || row.user.blocked) return null;

  // An impersonated session is only as good as the admin behind it: if they were blocked or
  // lost the users permission since, the session ends instead of running to its expiry.
  if (row.session.impersonatorUserId) {
    const [impersonator] = await db
      .select({ blocked: schema.users.blocked, admin: schema.whitelabelAdmins })
      .from(schema.users)
      .innerJoin(
        schema.whitelabelAdmins,
        and(eq(schema.whitelabelAdmins.userId, schema.users.id), eq(schema.whitelabelAdmins.whitelabelId, wl.id)),
      )
      .where(eq(schema.users.id, row.session.impersonatorUserId))
      .limit(1);
    if (!impersonator || impersonator.blocked || !hasAdminPermission(impersonator.admin, "users")) return null;
  }

  return { user: row.user, whitelabel: wl, impersonatorUserId: row.session.impersonatorUserId };
});

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/* ------------------------------------------------------------------ */
/* Authorization helpers                                               */
/* ------------------------------------------------------------------ */

export type AdminRecord = typeof schema.whitelabelAdmins.$inferSelect;

export async function getAdminRecord(session: Session): Promise<AdminRecord | null> {
  const [row] = await db
    .select()
    .from(schema.whitelabelAdmins)
    .where(
      and(
        eq(schema.whitelabelAdmins.whitelabelId, session.whitelabel.id),
        eq(schema.whitelabelAdmins.userId, session.user.id),
      ),
    )
    .limit(1);
  return row ?? null;
}

export function hasAdminPermission(admin: AdminRecord | null, perm: keyof AdminPermissions): boolean {
  return !!admin && (admin.superAdmin || admin.permissions[perm]);
}

/** For reseller-panel pages: a white-label admin with the given permission. */
export async function requireAdmin(perm?: keyof AdminPermissions) {
  const session = await requireSession();
  const admin = await getAdminRecord(session);
  if (!admin || (perm && !hasAdminPermission(admin, perm))) redirect("/app");
  return { session, admin };
}

export type WorkspaceAccess = {
  session: Session;
  workspace: typeof schema.workspaces.$inferSelect;
  role: (typeof schema.memberRole.enumValues)[number];
};

/** For client-app pages: the user must be a member of the workspace (or a reseller admin). */
export async function requireWorkspace(rawId: string): Promise<WorkspaceAccess> {
  const session = await requireSession();
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) redirect("/app");

  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(
      and(
        eq(schema.workspaces.id, id),
        eq(schema.workspaces.whitelabelId, session.whitelabel.id),
        isNull(schema.workspaces.deletedAt),
      ),
    )
    .limit(1);
  if (!ws) redirect("/app");

  const [member] = await db
    .select({ role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .where(and(eq(schema.workspaceMembers.workspaceId, id), eq(schema.workspaceMembers.userId, session.user.id)))
    .limit(1);
  if (member) return { session, workspace: ws, role: member.role };

  const admin = await getAdminRecord(session);
  if (hasAdminPermission(admin, "workspaces")) return { session, workspace: ws, role: "admin" };
  redirect("/app");
}

/** Non-redirecting check: is the signed-in user (if any) on this workspace's team? */
export async function isWorkspaceTeam(workspaceId: number): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const [member] = await db
    .select({ role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .where(and(eq(schema.workspaceMembers.workspaceId, workspaceId), eq(schema.workspaceMembers.userId, session.user.id)))
    .limit(1);
  if (member) return true;
  return hasAdminPermission(await getAdminRecord(session), "workspaces");
}

export function canManage(role: WorkspaceAccess["role"]) {
  return role === "owner" || role === "admin";
}

/** Server-action guard: owners and admins only. `action` completes "You don't have permission to ...". */
export async function requireManager(wsId: string, action: string): Promise<WorkspaceAccess> {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error(`You don't have permission to ${action}.`);
  return access;
}

/** Server-action guard: any team role except read-only viewers. */
export async function requireMember(wsId: string): Promise<WorkspaceAccess> {
  const access = await requireWorkspace(wsId);
  if (access.role === "viewer") throw new Error("Read-only access");
  return access;
}
