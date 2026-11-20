"use client";

import { useState } from "react";

/*
 * Chart colors: categorical slots 1-3 of the reference palette, validated for
 * colour-blind separation (all pairs). Aqua is below 3:1 on the surface, so every
 * series also has a direct end label and the data is available as a table.
 */
const SERIES = [
  { key: "received", label: "Received", color: "#2a78d6" },
  { key: "bot", label: "Bot replies", color: "#eb6834" },
  { key: "agent", label: "Agent replies", color: "#1baf7a" },
] as const;

type Day = { day: string; received: number; bot: number; agent: number };

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });

/** Axis scale with whole-number steps of 1, 2 or 5 (×10ⁿ), so every tick label is exact. */
function niceScale(v: number) {
  // Smallest step from 1, 2, 5, 10, 20, 50… that needs at most 5 intervals.
  let step = 1;
  search: for (let e = 0; e < 12; e++) {
    for (const m of [1, 2, 5]) {
      step = m * 10 ** e;
      if (Math.ceil(v / step) <= 5) break search;
    }
  }
  const max = Math.max(step, Math.ceil(v / step) * step);
  return { max, ticks: Array.from({ length: max / step + 1 }, (_, i) => i * step) };
}

export function MessagesChart({ data }: { data: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 260;
  const m = { top: 12, right: 96, bottom: 28, left: 40 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const { max, ticks } = niceScale(Math.max(1, ...data.flatMap((d) => SERIES.map((s) => d[s.key]))));
  const x = (i: number) => m.left + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => m.top + ih - (v / max) * ih;

  // End labels: start at each line's last value, then push apart to avoid collisions.
  const last = data.length - 1;
  const ends = SERIES.map((s) => ({ ...s, y: y(data[last]?.[s.key] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

  const hovered = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Messages per day for the last 14 days: received, bot replies and agent replies">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={m.left + iw} y1={y(t)} y2={y(t)} stroke="#ececea" strokeWidth={1} />
              <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="#6b7280">
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            i % 2 === last % 2 ? (
              <text key={d.day} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#6b7280">
                {fmtDay(d.day)}
              </text>
            ) : null,
          )}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={m.top} y2={m.top + ih} stroke="#9ca3af" strokeWidth={1} /> : null}
          {SERIES.map((s) => (
            <polyline
              key={s.key}
              points={data.map((d, i) => `${x(i)},${y(d[s.key])}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {SERIES.map((s) => {
            const i = hover ?? last;
            const v = data[i]?.[s.key] ?? 0;
            return <circle key={s.key} cx={x(i)} cy={y(v)} r={4} fill={s.color} stroke="#ffffff" strokeWidth={2} />;
          })}
          {ends.map((e) => (
            <text key={e.key} x={m.left + iw + 10} y={e.y} dy="0.32em" fontSize={11} fill="#374151">
              {e.label}
            </text>
          ))}
          {/* Hit targets: a full-height column per day, wider than any mark. */}
          {data.map((d, i) => (
            <rect
              key={d.day}
              x={x(i) - iw / Math.max(1, data.length - 1) / 2}
              y={m.top}
              width={iw / Math.max(1, data.length - 1)}
              height={ih}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
        </svg>
        {hovered && hover !== null ? (
          <div
            className="pointer-events-none absolute top-2 rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-md"
            style={{
              left: `${(x(hover) / W) * 100}%`,
              transform: hover > data.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
            }}
          >
            <p className="mb-1 font-medium">{fmtDay(hovered.day)}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex items-center gap-2 text-muted">
                <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
                {s.label}: <span className="font-medium text-foreground">{hovered[s.key]}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-link">Show as table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-medium">Day</th>
              {SERIES.map((s) => (
                <th key={s.key} className="py-1 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day} className="border-t border-border">
                <td className="py-1">{fmtDay(d.day)}</td>
                {SERIES.map((s) => (
                  <td key={s.key} className="py-1 text-right tabular-nums">
                    {d[s.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

const CHANNEL_NAMES: Record<string, string> = {
  webchat: "Website chat",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  instagram: "Instagram",
  telegram: "Telegram",
  sms: "SMS",
  viber: "Viber",
  email: "Email",
};

/** Single-series horizontal bars, sorted, with values beside each bar. */
export function ChannelBars({ data }: { data: { channel: string; contacts: number }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...data.map((d) => d.contacts));
  if (!data.length) return <p className="text-sm text-muted">No contacts yet.</p>;
  return (
    <ul className="space-y-2.5" aria-label="Contacts by channel">
      {data.map((d) => (
        <li
          key={d.channel}
          className="grid grid-cols-[6.5rem_1fr] items-center gap-3 text-sm"
          onMouseEnter={() => setHover(d.channel)}
          onMouseLeave={() => setHover(null)}
        >
          <span className="truncate text-muted">{CHANNEL_NAMES[d.channel] ?? d.channel}</span>
          <span className="flex items-center gap-2">
            <span
              className="block h-5 rounded-r"
              style={{ width: `${Math.max(2, (d.contacts / max) * 85)}%`, background: "#2a78d6", opacity: hover && hover !== d.channel ? 0.55 : 1 }}
            />
            <span className="tabular-nums">{d.contacts}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
