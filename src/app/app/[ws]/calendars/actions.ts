"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { cancelBooking } from "@/lib/booking";

async function manager(wsId: string) {
  const access = await requireWorkspace(wsId);
  if (!canManage(access.role)) throw new Error("Only owners and admins can manage calendars.");
  return access;
}

/** Mon–Fri 10:00–18:00 to start with. */
const DEFAULT_HOURS: schema.WeeklyHours = Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["10:00", "18:00"]]]));

export async function createCalendar(wsId: string, form: FormData) {
  const { workspace } = await manager(wsId);
  const name = String(form.get("name") ?? "").trim().slice(0, 80) || "Appointments";
  const [cal] = await db
    .insert(schema.calendars)
    .values({ workspaceId: workspace.id, name, timezone: workspace.timezone, hours: DEFAULT_HOURS })
    .returning();
  redirect(`/app/${workspace.id}/calendars/${cal.id}`);
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const calSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500),
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown timezone"),
  slotMinutes: z.number().int().min(5).max(480),
  daysAhead: z.number().int().min(1).max(365),
  minNoticeMinutes: z.number().int().min(0).max(10_080),
  capacity: z.number().int().min(1).max(100),
  active: z.boolean(),
  hours: z.record(z.enum(["0", "1", "2", "3", "4", "5", "6"]), z.array(z.tuple([time, time])).max(4)),
});

export async function saveCalendar(wsId: string, id: number, input: unknown): Promise<{ ok: boolean; error?: string }> {
  const { workspace } = await manager(wsId);
  const parsed = calSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (Object.values(parsed.data.hours).flat().some(([a, b]) => a >= b)) return { ok: false, error: "Each day's closing time must be after its opening time." };
  await db
    .update(schema.calendars)
    .set(parsed.data)
    .where(and(eq(schema.calendars.id, id), eq(schema.calendars.workspaceId, workspace.id)));
  revalidatePath(`/app/${workspace.id}/calendars`);
  return { ok: true };
}

export async function cancelBookingAction(wsId: string, calendarId: number, bookingId: number) {
  const access = await requireWorkspace(wsId);
  if (access.role === "viewer") return;
  const [cal] = await db
    .select()
    .from(schema.calendars)
    .where(and(eq(schema.calendars.id, calendarId), eq(schema.calendars.workspaceId, access.workspace.id)));
  if (!cal) return;
  await cancelBooking(cal, bookingId, "business");
  revalidatePath(`/app/${access.workspace.id}/calendars/${cal.id}`);
}
