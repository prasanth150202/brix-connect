"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Field, Input } from "@/components/ui";
import type { WeeklyHours } from "@/db/schema";
import { saveCalendar } from "../actions";

type Cal = {
  name: string;
  description: string;
  timezone: string;
  slotMinutes: number;
  daysAhead: number;
  minNoticeMinutes: number;
  capacity: number;
  active: boolean;
  hours: WeeklyHours;
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function CalendarEditor({ wsId, id, initial, readOnly }: { wsId: string; id: number; initial: Cal; readOnly: boolean }) {
  const [cal, setCal] = useState(initial);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (p: Partial<Cal>) => setCal((c) => ({ ...c, ...p }));
  const num = (v: string, min: number) => Math.max(min, Math.round(Number(v) || min));

  return (
    <form
      className="space-y-5 rounded-xl border border-border bg-surface p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setStatus(null);
        start(async () => {
          const r = await saveCalendar(wsId, id, cal);
          setStatus(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.error ?? "Couldn't save" });
        });
      }}
    >
      <h2 className="font-semibold">Settings</h2>
      <fieldset disabled={readOnly} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <Input value={cal.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} />
          </Field>
          <Field label="Timezone">
            <Input value={cal.timezone} onChange={(e) => set({ timezone: e.target.value })} />
          </Field>
        </div>
        <Field label="Description (shown on the booking page)">
          <Input value={cal.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Slot length (min)">
            <Input type="number" min={5} max={480} value={cal.slotMinutes} onChange={(e) => set({ slotMinutes: num(e.target.value, 5) })} />
          </Field>
          <Field label="Bookable days ahead">
            <Input type="number" min={1} max={365} value={cal.daysAhead} onChange={(e) => set({ daysAhead: num(e.target.value, 1) })} />
          </Field>
          <Field label="Minimum notice (min)">
            <Input type="number" min={0} value={cal.minNoticeMinutes} onChange={(e) => set({ minNoticeMinutes: num(e.target.value, 0) })} />
          </Field>
          <Field label="Bookings per slot">
            <Input type="number" min={1} max={100} value={cal.capacity} onChange={(e) => set({ capacity: num(e.target.value, 1) })} />
          </Field>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Opening hours</p>
          <div className="space-y-2">
            {DAYS.map((label, d) => {
              const range = cal.hours[String(d)]?.[0];
              return (
                <div key={d} className="flex flex-wrap items-center gap-3 text-sm">
                  <label className="flex w-32 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!!range}
                      onChange={(e) =>
                        set({ hours: { ...cal.hours, [String(d)]: e.target.checked ? [["10:00", "18:00"]] : [] } })
                      }
                      className="accent-[var(--brand-primary)]"
                    />
                    {label}
                  </label>
                  {range ? (
                    <>
                      <input
                        type="time"
                        value={range[0]}
                        onChange={(e) => set({ hours: { ...cal.hours, [String(d)]: [[e.target.value, range[1]]] } })}
                        className="rounded-md border border-border px-2 py-1"
                        aria-label={`${label} opens`}
                      />
                      <span className="text-muted">to</span>
                      <input
                        type="time"
                        value={range[1]}
                        onChange={(e) => set({ hours: { ...cal.hours, [String(d)]: [[range[0], e.target.value]] } })}
                        className="rounded-md border border-border px-2 py-1"
                        aria-label={`${label} closes`}
                      />
                    </>
                  ) : (
                    <span className="text-muted">Closed</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <Checkbox checked={cal.active} onChange={(e) => set({ active: e.target.checked })} label="Taking bookings" />
      </fieldset>
      <div className="flex items-center gap-3">
        <Button disabled={readOnly || pending}>{pending ? "Saving…" : "Save calendar"}</Button>
        {status ? <span className={`text-sm ${status.ok ? "text-green-700" : "text-red-600"}`}>{status.text}</span> : null}
      </div>
    </form>
  );
}
