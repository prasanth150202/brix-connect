import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { schedule } from "./jobs";
import { conversationFor, sendOutbound } from "./messages";
import { contactJson, dispatchWebhook } from "./webhooks";
import { authSecret } from "./env";

type Calendar = typeof schema.calendars.$inferSelect;
type Booking = typeof schema.bookings.$inferSelect;

const MIN = 60_000;

/* ---------------- Time zones (no library) ---------------- */

/** Offset of `tz` from UTC at instant `t`, in ms (e.g. +5:30 → 19800000). */
function tzOffset(t: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(t))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}

/** The UTC instant for a wall-clock time in `tz`. Correct across DST changes. */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffset(guess, tz);
  t = guess - tzOffset(t, tz); // second pass settles DST edges
  return new Date(t);
}

/** Calendar date (y, m, d) and weekday in `tz` for instant `t`. */
function localDate(t: number, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, weekday };
}

export function formatSlot(d: Date, tz: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);
}

/* ---------------- Availability ---------------- */

export type Slot = { start: string; end: string };

/** Free slots from now until `daysAhead`, respecting notice, opening hours and capacity. */
export async function availableSlots(cal: Calendar): Promise<Slot[]> {
  const now = Date.now();
  const earliest = now + cal.minNoticeMinutes * MIN;
  const horizon = now + cal.daysAhead * 86_400_000;

  const taken = await db
    .select({ startsAt: schema.bookings.startsAt, n: sql<number>`count(*)::int` })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.calendarId, cal.id), eq(schema.bookings.status, "confirmed"), gte(schema.bookings.startsAt, new Date(now))))
    .groupBy(schema.bookings.startsAt);
  const takenCount = new Map(taken.map((t) => [t.startsAt.getTime(), t.n]));

  const slots: Slot[] = [];
  for (let day = 0; day <= cal.daysAhead; day++) {
    const { y, m, d, weekday } = localDate(now + day * 86_400_000, cal.timezone);
    for (const [from, to] of cal.hours[String(weekday)] ?? []) {
      const [fh, fm] = from.split(":").map(Number);
      const [th, tm] = to.split(":").map(Number);
      const rangeEnd = zonedToUtc(y, m, d, th, tm, cal.timezone).getTime();
      for (let s = zonedToUtc(y, m, d, fh, fm, cal.timezone).getTime(); s + cal.slotMinutes * MIN <= rangeEnd; s += cal.slotMinutes * MIN) {
        if (s < earliest || s > horizon) continue;
        if ((takenCount.get(s) ?? 0) >= cal.capacity) continue;
        slots.push({ start: new Date(s).toISOString(), end: new Date(s + cal.slotMinutes * MIN).toISOString() });
      }
    }
  }
  return slots;
}

/* ---------------- Personal booking links ---------------- */

const LINK_DAYS = 7;
const sign = (data: string) => createHmac("sha256", authSecret()).update(`booking:${data}`).digest("base64url").slice(0, 22);

/** A link token tying a booking to a contact. Expires after a week. */
export function bookingToken(contactId: number, calendarId: number): string {
  const exp = Math.floor(Date.now() / 1000) + LINK_DAYS * 86_400;
  const data = `${contactId}.${calendarId}.${exp}`;
  return `${data}.${sign(data)}`;
}

export function verifyBookingToken(token: string | null | undefined, calendarId: number): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]{22})$/.exec(token ?? "");
  if (!m || Number(m[2]) !== calendarId || Number(m[3]) < Date.now() / 1000) return null;
  const expected = Buffer.from(sign(`${m[1]}.${m[2]}.${m[3]}`));
  const given = Buffer.from(m[4]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? Number(m[1]) : null;
}

/* ---------------- Booking ---------------- */

export type BookingInput = { start: string; name: string; phone?: string; email?: string; note?: string; contactId: number | null };

export async function createBooking(cal: Calendar, input: BookingInput): Promise<{ ok: true; booking: Booking } | { ok: false; error: string }> {
  const start = new Date(input.start);
  if (Number.isNaN(start.getTime())) return { ok: false, error: "Pick a time." };
  // Only times this calendar actually offers.
  const free = await availableSlots(cal);
  if (!free.some((s) => s.start === start.toISOString())) return { ok: false, error: "Sorry, that time was just taken. Please pick another." };

  const booking = await db.transaction(async (tx) => {
    // Serialize bookings per calendar so capacity can't be exceeded by a race.
    await tx.execute(sql`select pg_advisory_xact_lock(${7_000_000_000 + cal.id})`);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.bookings)
      .where(and(eq(schema.bookings.calendarId, cal.id), eq(schema.bookings.startsAt, start), eq(schema.bookings.status, "confirmed")));
    if (n >= cal.capacity) return null;
    const [b] = await tx
      .insert(schema.bookings)
      .values({
        calendarId: cal.id,
        contactId: input.contactId,
        startsAt: start,
        endsAt: new Date(start.getTime() + cal.slotMinutes * MIN),
        name: input.name,
        phone: input.phone || null,
        email: input.email || null,
        note: input.note ?? "",
      })
      .returning();
    return b;
  });
  if (!booking) return { ok: false, error: "Sorry, that time was just taken. Please pick another." };

  const when = formatSlot(start, cal.timezone);
  const contact = input.contactId ? (await db.select().from(schema.contacts).where(eq(schema.contacts.id, input.contactId)))[0] : null;
  if (contact) {
    const conversation = await conversationFor(contact);
    await sendOutbound(conversation, { type: "text", text: `✅ You're booked: ${cal.name}, ${when}. We'll remind you an hour before.` }, { type: "bot" });
  }
  const reminderAt = start.getTime() - 60 * MIN;
  if (contact && reminderAt > Date.now()) {
    await schedule({ type: "booking.reminder", workspaceId: cal.workspaceId, payload: { bookingId: booking.id }, runAt: new Date(reminderAt), key: `booking-reminder:${booking.id}` });
  }
  await dispatchWebhook(cal.workspaceId, "booking.created", bookingJson(booking, cal, contact));
  return { ok: true, booking };
}

export async function cancelBooking(cal: Calendar, bookingId: number, by: "business" | "customer") {
  const [b] = await db
    .update(schema.bookings)
    .set({ status: "cancelled" })
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.calendarId, cal.id), eq(schema.bookings.status, "confirmed")))
    .returning();
  if (!b) return false;
  const contact = b.contactId ? (await db.select().from(schema.contacts).where(eq(schema.contacts.id, b.contactId)))[0] : null;
  if (contact && by === "business") {
    const conversation = await conversationFor(contact);
    await sendOutbound(conversation, { type: "text", text: `Your appointment (${cal.name}, ${formatSlot(b.startsAt, cal.timezone)}) has been cancelled.` }, { type: "bot" });
  }
  await dispatchWebhook(cal.workspaceId, "booking.cancelled", bookingJson(b, cal, contact));
  return true;
}

/** Job: remind the contact an hour before, if the booking still stands. */
export async function sendReminder(bookingId: number) {
  const [row] = await db
    .select({ b: schema.bookings, cal: schema.calendars, contact: schema.contacts })
    .from(schema.bookings)
    .innerJoin(schema.calendars, eq(schema.bookings.calendarId, schema.calendars.id))
    .innerJoin(schema.contacts, eq(schema.bookings.contactId, schema.contacts.id))
    .where(eq(schema.bookings.id, bookingId));
  if (!row || row.b.status !== "confirmed") return;
  const conversation = await conversationFor(row.contact);
  await sendOutbound(conversation, { type: "text", text: `⏰ Reminder: ${row.cal.name} at ${formatSlot(row.b.startsAt, row.cal.timezone)}.` }, { type: "bot" });
}

function bookingJson(b: Booking, cal: Calendar, contact: typeof schema.contacts.$inferSelect | null | undefined) {
  return {
    booking: { id: b.id, calendar: { id: cal.id, name: cal.name }, starts_at: b.startsAt.toISOString(), ends_at: b.endsAt.toISOString(), name: b.name, phone: b.phone, email: b.email, note: b.note, status: b.status },
    contact: contact ? contactJson(contact) : null,
  };
}

export async function upcomingBookings(calendarId: number) {
  return db
    .select({ b: schema.bookings, contactName: schema.contacts.name })
    .from(schema.bookings)
    .leftJoin(schema.contacts, eq(schema.bookings.contactId, schema.contacts.id))
    .where(and(eq(schema.bookings.calendarId, calendarId), gte(schema.bookings.endsAt, new Date()), lt(schema.bookings.startsAt, new Date(Date.now() + 90 * 86_400_000))))
    .orderBy(schema.bookings.startsAt);
}
