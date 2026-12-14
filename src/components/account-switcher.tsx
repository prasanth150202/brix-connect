"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type AccountOption = { id: number; name: string; role: string; active: boolean };

/** Shows the current bot account and lets people who belong to several of them jump between them. */
export function AccountSwitcher({ current, accounts }: { current: AccountOption; accounts: AccountOption[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) {
        setOpen(false);
        if (e instanceof KeyboardEvent) button.current?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    if (r) {
      // Open beside the button on a wide screen; below it inside the mobile drawer.
      const beside = window.innerWidth >= 768 && document.documentElement.dataset.sidebar === "collapsed";
      setPos({ top: beside ? r.top : r.bottom + 6, left: beside ? r.right + 10 : r.left });
    }
    setOpen((o) => !o);
  };

  const many = accounts.length > 1;
  return (
    <div className="mb-4">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={current.name}
        onClick={toggle}
        className="sb-account flex w-full items-center gap-2.5 rounded-2xl bg-white/8 px-3 py-2.5 text-left ring-1 ring-white/10 transition hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/15 text-sm font-semibold text-white">{current.name.slice(0, 1).toUpperCase()}</span>
        <span className="sb-label min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-white">{current.name}</span>
          <span className="text-xs text-white/50">{many ? `${accounts.length} accounts` : "Your accounts"}</span>
        </span>
        <svg viewBox="0 0 24 24" className="sb-label size-4 shrink-0 text-white/50" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 9l5-5 5 5M7 15l5 5 5-5" />
        </svg>
      </button>
      {open ? (
        <div ref={menu} role="menu" aria-label="Switch account" style={{ top: pos.top, left: pos.left }} className="fixed z-50 max-h-[70vh] w-64 overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 text-foreground shadow-2xl">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Bot accounts</p>
          {accounts.map((a) => (
            <Link
              key={a.id}
              role="menuitem"
              href={`/app/${a.id}`}
              onClick={() => setOpen(false)}
              aria-current={a.id === current.id ? "true" : undefined}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-gray-100 aria-[current=true]:bg-gray-100"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-gray-200 text-xs font-semibold">{a.name.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              {!a.active ? <span className="text-xs text-red-600">off</span> : <span className="text-xs text-muted">{a.role}</span>}
              {a.id === current.id ? <span aria-hidden="true">✓</span> : null}
            </Link>
          ))}
          <div className="my-1 border-t border-border" />
          <Link role="menuitem" href="/app" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm text-muted hover:bg-gray-100 hover:text-foreground">
            All accounts &amp; new account
          </Link>
        </div>
      ) : null}
    </div>
  );
}
