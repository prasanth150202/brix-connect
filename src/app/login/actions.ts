"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requestLoginCode, requireSession, verifyLoginCode } from "@/lib/auth";
import { requireWhitelabel } from "@/lib/tenant";
import { rateLimit, requestIp } from "@/lib/rate-limit";

type Result = { ok: true; isNewUser?: boolean } | { ok: false; error: string };

const emailSchema = z.email().max(254);

export async function sendCodeAction(email: string): Promise<Result> {
  if (!(await rateLimit(`login-send:${await requestIp()}`, 10, 600))) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
  const parsed = emailSchema.safeParse(email.trim());
  if (!parsed.success) return { ok: false, error: "Enter a valid email address." };
  return requestLoginCode(await requireWhitelabel(), parsed.data);
}

export async function verifyCodeAction(email: string, code: string): Promise<Result> {
  if (!(await rateLimit(`login-verify:${await requestIp()}`, 30, 600))) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
  const parsed = emailSchema.safeParse(email.trim());
  if (!parsed.success) return { ok: false, error: "Enter a valid email address." };
  return verifyLoginCode(await requireWhitelabel(), parsed.data, code);
}

export async function saveNameAction(name: string): Promise<Result> {
  const session = await requireSession();
  const clean = name.trim().slice(0, 80);
  if (!clean) return { ok: false, error: "Enter your name." };
  await db.update(schema.users).set({ name: clean }).where(eq(schema.users.id, session.user.id));
  return { ok: true };
}
