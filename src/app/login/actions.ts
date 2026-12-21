"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { loginWithPassword, normalizeEmail, requireSession } from "@/lib/auth";
import { PASSWORD_MAX } from "@/lib/password";
import { requireWhitelabel } from "@/lib/tenant";
import { rateLimit, requestIp } from "@/lib/rate-limit";

type Result = { ok: true; isNewUser?: boolean } | { ok: false; error: string };

const emailSchema = z.email().max(254);

export async function passwordLoginAction(email: string, password: string): Promise<Result> {
  if (!(await rateLimit(`login-ip:${await requestIp()}`, 30, 600))) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
  const parsed = emailSchema.safeParse(email.trim());
  if (!parsed.success) return { ok: false, error: "Enter a valid email address." };
  if (typeof password !== "string" || password.length === 0 || password.length > PASSWORD_MAX) {
    return { ok: false, error: "Incorrect email or password." };
  }
  const wl = await requireWhitelabel();
  // Per-account limit as well, so one address can't be guessed at from many IPs.
  if (!(await rateLimit(`login-acct:${wl.id}:${normalizeEmail(parsed.data)}`, 10, 900))) {
    return { ok: false, error: "Too many attempts for this account. Try again in a few minutes." };
  }
  return loginWithPassword(wl, parsed.data, password);
}

export async function saveNameAction(name: string): Promise<Result> {
  const session = await requireSession();
  const clean = name.trim().slice(0, 80);
  if (!clean) return { ok: false, error: "Enter your name." };
  await db.update(schema.users).set({ name: clean }).where(eq(schema.users.id, session.user.id));
  return { ok: true };
}
