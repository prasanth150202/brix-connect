"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { createBooking, formatSlot, verifyBookingToken } from "@/lib/booking";
import { rateLimit, requestIp } from "@/lib/rate-limit";

const schemaIn = z.object({
  start: z.string().datetime(),
  name: z.string().trim().min(1, "Enter your name").max(100),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email(), z.literal("")]).optional(),
  note: z.string().trim().max(500).optional(),
});

/** Public: book a slot. A valid personal token links the booking to the chat contact. */
export async function bookSlot(calendarId: number, token: string | null, input: unknown): Promise<{ ok: true; when: string } | { ok: false; error: string }> {
  if (!(await rateLimit(`booking:${await requestIp()}`, 10, 600))) return { ok: false, error: "Too many attempts. Please try again later." };
  const parsed = schemaIn.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const [cal] = await db
    .select()
    .from(schema.calendars)
    .innerJoin(schema.workspaces, eq(schema.calendars.workspaceId, schema.workspaces.id))
    .where(and(eq(schema.calendars.id, calendarId), eq(schema.calendars.active, true)));
  if (!cal || !cal.workspaces.active || cal.workspaces.deletedAt) return { ok: false, error: "This calendar isn't taking bookings." };

  const contactId = verifyBookingToken(token, calendarId);
  if (!contactId && !parsed.data.phone && !parsed.data.email) return { ok: false, error: "Enter a phone number or email so we can reach you." };
  const r = await createBooking(cal.calendars, { ...parsed.data, contactId });
  return r.ok ? { ok: true, when: formatSlot(r.booking.startsAt, cal.calendars.timezone) } : r;
}
