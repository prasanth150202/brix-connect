import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "btn-shine bg-brand text-white hover:brightness-110 active:brightness-95",
  secondary: "border border-border bg-surface text-foreground card-shadow hover:border-gray-300 hover:bg-gray-50",
  danger: "bg-red-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2)] hover:bg-red-700",
  ghost: "text-foreground hover:bg-gray-100",
};
const btnBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 disabled:pointer-events-none";

export function Button({ variant = "primary", className, ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={cx(btnBase, variants[variant], className)} {...p} />;
}

export function ButtonLink({
  variant = "primary",
  className,
  ...p
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cx(btnBase, variants[variant], className)} {...p} />;
}

export function Input({ className, ...p }: ComponentProps<"input">) {
  return (
    <input
      className={cx(
        "w-full rounded-xl border border-border bg-white/80 px-3.5 py-2.5 text-sm shadow-[inset_0_1px_2px_rgb(60_40_10/0.04)] outline-none transition placeholder:text-gray-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10",
        className,
      )}
      {...p}
    />
  );
}

export function Select({ className, ...p }: ComponentProps<"select">) {
  return (
    <select
      className={cx(
        "w-full rounded-xl border border-border bg-white/80 px-3.5 py-2.5 text-sm shadow-[inset_0_1px_2px_rgb(60_40_10/0.04)] outline-none transition placeholder:text-gray-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10",
        className,
      )}
      {...p}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Checkbox({ label, hint, ...p }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand-primary)]" {...p} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div className={cx("card-shadow rounded-2xl border border-border bg-surface p-6", className)} {...p} />;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <span aria-hidden="true" className="mb-3 block h-1 w-8 rounded-full bg-accent" />
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {description ? <p className="mt-2 max-w-prose text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex w-full flex-wrap gap-2 sm:w-auto">{actions}</div> : null}
    </div>
  );
}

export function Badge({ tone = "gray", children }: { tone?: "gray" | "green" | "red" | "amber"; children: ReactNode }) {
  const tones = {
    gray: "bg-gray-100 text-gray-700 ring-gray-200 before:bg-gray-400",
    green: "bg-green-50 text-green-800 ring-green-200 before:bg-green-500",
    red: "bg-red-50 text-red-800 ring-red-200 before:bg-red-500",
    amber: "bg-amber-50 text-amber-800 ring-amber-200 before:bg-amber-500",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset before:size-1.5 before:rounded-full",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: string }) {
  return (
    <div className="card-shadow overflow-x-auto rounded-2xl border border-border bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-[11px] uppercase tracking-[0.1em] text-muted">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-3.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70 [&>tr]:transition-colors [&>tr:hover]:bg-gray-50">{children}</tbody>
      </table>
      {empty ? <p className="px-4 py-10 text-center text-sm text-muted">{empty}</p> : null}
    </div>
  );
}

export function Td({ className, ...p }: ComponentProps<"td">) {
  return <td className={cx("px-4 py-3 align-middle", className)} {...p} />;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <Card className="relative overflow-hidden p-5">
      <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 size-28 rounded-full bg-accent/15 blur-2xl" />
      <p className="relative text-sm text-muted">{label}</p>
      <p className="relative mt-2 font-display text-4xl font-semibold tracking-tight">{value}</p>
      {sub ? <p className="relative mt-1.5 text-xs text-muted">{sub}</p> : null}
    </Card>
  );
}

export function ComingSoon({ title, items, milestone }: { title: string; items: string[]; milestone: string }) {
  return (
    <div>
      <PageHeader title={title} />
      <Card>
        <Badge tone="amber">{milestone}</Badge>
        <p className="mt-3 text-sm text-muted">Planned for this section:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export { cx };
