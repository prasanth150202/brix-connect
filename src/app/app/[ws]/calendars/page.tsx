import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { Badge, Button, Input, PageHeader, Table, Td } from "@/components/ui";
import { createCalendar } from "./actions";

export const metadata: Metadata = { title: "Appointment booking" };

export default async function CalendarsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const rows = await db
    .select({
      c: schema.calendars,
      upcoming: sql<number>`(select count(*)::int from bookings b where b.calendar_id = ${schema.calendars.id} and b.status = 'confirmed' and b.starts_at > now())`,
    })
    .from(schema.calendars)
    .where(eq(schema.calendars.workspaceId, workspace.id))
    .orderBy(asc(schema.calendars.createdAt));

  return (
    <div className="space-y-6">
      <Link href={`/app/${wsId}/tools`} className="text-sm text-muted hover:text-foreground">
        ← Tools
      </Link>
      <PageHeader
        title="Appointment booking"
        description="Let contacts book a time. Add a “Booking link” step to a flow, or share a calendar's public link."
        actions={
          canManage(role) ? (
            <form action={createCalendar.bind(null, wsId)} className="flex gap-2">
              <Input name="name" placeholder="e.g. Consultation" className="w-48" />
              <Button>Create calendar</Button>
            </form>
          ) : null
        }
      />
      <Table head={["Calendar", "Slot", "Upcoming bookings", "Status"]} empty={rows.length ? undefined : "No calendars yet."}>
        {rows.map(({ c, upcoming }) => (
          <tr key={c.id}>
            <Td className="font-medium">
              <Link href={`/app/${wsId}/calendars/${c.id}`} className="hover:text-brand hover:underline">
                {c.name}
              </Link>
            </Td>
            <Td>{c.slotMinutes} min</Td>
            <Td>{upcoming}</Td>
            <Td>{c.active ? <Badge tone="green">Taking bookings</Badge> : <Badge>Paused</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
