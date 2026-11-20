import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { availableSlots, verifyBookingToken } from "@/lib/booking";
import { Picker } from "./picker";

export const metadata: Metadata = { title: "Book a time", robots: { index: false } };

export default async function BookingPage({ params, searchParams }: { params: Promise<{ calendarId: string }>; searchParams: Promise<{ t?: string }> }) {
  const id = Number((await params).calendarId);
  const token = (await searchParams).t ?? null;
  const [row] = await db
    .select({ cal: schema.calendars, ws: schema.workspaces })
    .from(schema.calendars)
    .innerJoin(schema.workspaces, eq(schema.calendars.workspaceId, schema.workspaces.id))
    .where(and(eq(schema.calendars.id, Number.isSafeInteger(id) ? id : 0), eq(schema.calendars.active, true)));
  if (!row || !row.ws.active || row.ws.deletedAt) notFound();

  const contactId = verifyBookingToken(token, row.cal.id);
  const contact = contactId ? (await db.select().from(schema.contacts).where(eq(schema.contacts.id, contactId)))[0] : null;
  const slots = await availableSlots(row.cal);

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-sm text-muted">{row.ws.name}</p>
      <h1 className="text-2xl font-semibold">{row.cal.name}</h1>
      {row.cal.description ? <p className="mt-1 text-muted">{row.cal.description}</p> : null}
      <p className="mt-1 text-sm text-muted">
        {row.cal.slotMinutes} minutes · times shown in {row.cal.timezone}
      </p>
      <Picker
        calendarId={row.cal.id}
        token={contactId ? token : null}
        timezone={row.cal.timezone}
        slots={slots}
        prefill={{ name: contact?.name && contact.name !== "Unknown" ? contact.name : "", phone: contact?.phone ?? "", email: contact?.email ?? "" }}
      />
    </main>
  );
}
