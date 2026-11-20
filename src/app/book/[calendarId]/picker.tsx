"use client";

import { useMemo, useState, useTransition } from "react";
import { Button, Field, Input } from "@/components/ui";
import { bookSlot } from "./actions";

type Slot = { start: string; end: string };

export function Picker(props: {
  calendarId: number;
  token: string | null;
  timezone: string;
  slots: Slot[];
  prefill: { name: string; phone: string; email: string };
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState({ ...props.prefill, note: "" });
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const days = useMemo(() => {
    const dayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: props.timezone, weekday: "long", day: "numeric", month: "long" });
    const groups = new Map<string, Slot[]>();
    for (const s of props.slots) {
      const key = dayFmt.format(new Date(s.start));
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups.entries()];
  }, [props.slots, props.timezone]);
  const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: props.timezone, hour: "numeric", minute: "2-digit" });

  if (result?.ok) {
    return (
      <div className="mt-8 rounded-xl border border-green-200 bg-green-50 p-6 text-green-900">
        <p className="text-lg font-semibold">You&apos;re booked ✅</p>
        <p className="mt-1">{result.text}</p>
        {props.token ? <p className="mt-2 text-sm">We&apos;ve sent the details to your chat and will remind you an hour before.</p> : null}
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      {days.length === 0 ? <p className="text-muted">No free times right now. Please check back later.</p> : null}
      {days.map(([day, slots]) => (
        <section key={day}>
          <h2 className="mb-2 text-sm font-semibold">{day}</h2>
          <div className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <button
                key={s.start}
                type="button"
                onClick={() => setPicked(s.start)}
                aria-pressed={picked === s.start}
                className={`rounded-md border px-3 py-1.5 text-sm ${picked === s.start ? "border-brand bg-brand text-white" : "border-border bg-surface hover:border-brand"}`}
              >
                {timeFmt.format(new Date(s.start))}
              </button>
            ))}
          </div>
        </section>
      ))}

      {picked ? (
        <form
          className="space-y-3 rounded-xl border border-border bg-surface p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setResult(null);
            start(async () => {
              const r = await bookSlot(props.calendarId, props.token, { start: picked, ...form });
              setResult(r.ok ? { ok: true, text: r.when } : { ok: false, text: r.error });
              if (!r.ok) setPicked(null);
            });
          }}
        >
          <p className="font-medium">
            {new Intl.DateTimeFormat("en-IN", { timeZone: props.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date(picked))}
          </p>
          <Field label="Your name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} />
          </Field>
          {!props.token ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" maxLength={30} />
              </Field>
              <Field label="Email">
                <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" />
              </Field>
            </div>
          ) : null}
          <Field label="Anything we should know? (optional)">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} />
          </Field>
          <Button disabled={pending} className="w-full">
            {pending ? "Booking…" : "Confirm booking"}
          </Button>
        </form>
      ) : null}
      {result && !result.ok ? <p className="text-sm text-red-600">{result.text}</p> : null}
    </div>
  );
}
