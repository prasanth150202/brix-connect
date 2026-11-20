import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { formatSlot, upcomingBookings } from "@/lib/booking";
import { platformOrigin } from "@/lib/tenant-url";
import { Badge, Card, Table, Td } from "@/components/ui";
import { cancelBookingAction } from "../actions";
import { CalendarEditor } from "./editor";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const [cal] = await db
    .select()
    .from(schema.calendars)
    .where(and(eq(schema.calendars.id, Number(id) || 0), eq(schema.calendars.workspaceId, workspace.id)));
  if (!cal) notFound();
  const wsId = String(workspace.id);
  const bookings = await upcomingBookings(cal.id);
  const publicLink = `${await platformOrigin(workspace.whitelabelId)}/book/${cal.id}`;

  return (
    <div className="max-w-4xl space-y-6">
      <Link href={`/app/${wsId}/calendars`} className="text-sm text-muted hover:text-foreground">
        ← Appointment booking
      </Link>
      <h1 className="text-2xl font-semibold">{cal.name}</h1>
      <Card>
        <h2 className="font-semibold">Public booking page</h2>
        <p className="mt-1 text-sm text-muted">For your website or social profiles. People booking here enter their phone or email. In flows, use the “Booking link” step instead so the booking is linked to the chat.</p>
        <a href={publicLink} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all text-sm text-link hover:underline">
          {publicLink}
        </a>
      </Card>
      <div>
        <h2 className="mb-2 font-semibold">Upcoming</h2>
        <Table head={["When", "Name", "Contact", "Note", "Status", ""]} empty={bookings.length ? undefined : "No upcoming bookings."}>
          {bookings.map(({ b, contactName }) => (
            <tr key={b.id}>
              <Td className="whitespace-nowrap">{formatSlot(b.startsAt, cal.timezone)}</Td>
              <Td className="font-medium">{b.name}</Td>
              <Td className="text-muted">{contactName ?? b.phone ?? b.email ?? "—"}</Td>
              <Td className="max-w-48 truncate text-muted">{b.note || "—"}</Td>
              <Td>{b.status === "confirmed" ? <Badge tone="green">Confirmed</Badge> : <Badge tone="red">Cancelled</Badge>}</Td>
              <Td className="text-right">
                {b.status === "confirmed" && role !== "viewer" ? (
                  <form action={cancelBookingAction.bind(null, wsId, cal.id, b.id)}>
                    <button className="text-red-600 hover:underline">Cancel</button>
                  </form>
                ) : null}
              </Td>
            </tr>
          ))}
        </Table>
      </div>
      <CalendarEditor
        wsId={wsId}
        id={cal.id}
        readOnly={!canManage(role)}
        initial={{
          name: cal.name,
          description: cal.description,
          timezone: cal.timezone,
          slotMinutes: cal.slotMinutes,
          daysAhead: cal.daysAhead,
          minNoticeMinutes: cal.minNoticeMinutes,
          capacity: cal.capacity,
          active: cal.active,
          hours: cal.hours,
        }}
      />
    </div>
  );
}
