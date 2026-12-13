import Link from "next/link";
import type { ReactNode } from "react";
import { safeUrl } from "@/lib/brand";
import type { Session } from "@/lib/auth";
import { stopImpersonating } from "@/app/session-actions";
import { MobileNav } from "./mobile-nav";
import { SideNav } from "./side-nav";
import { SidebarToggle } from "./sidebar-toggle";
import { ThemeSwitcher } from "./theme-switcher";

/** Sidebar + top bar used by both the client app and the reseller admin panel. */
export function Shell({
  session,
  nav,
  sidebarTop,
  topRight,
  children,
}: {
  session: Session;
  nav: { href: string; label: string; exact?: boolean }[];
  sidebarTop?: ReactNode;
  topRight?: ReactNode;
  children: ReactNode;
}) {
  const logo = safeUrl(session.whitelabel.logoUrl);
  const mark = logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary reseller-hosted logo
    <img src={logo} alt="" className="size-9 rounded-xl bg-white/90 object-contain p-1" />
  ) : (
    <span className="grid size-9 place-items-center rounded-xl bg-accent font-display text-base font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
      {session.whitelabel.name.slice(0, 1)}
    </span>
  );
  const brand = (
    <Link href="/app" title={session.whitelabel.name} className="flex min-w-0 items-center gap-2.5 rounded-xl p-1 focus-visible:outline-2 focus-visible:outline-accent">
      {mark}
      <span className="sb-label truncate font-display text-lg font-semibold tracking-tight">{session.whitelabel.name}</span>
    </Link>
  );
  return (
    <div className="flex min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:shadow-lg"
      >
        Skip to content
      </a>
      <aside className="app-sidebar sticky top-3 m-3 mr-0 hidden ring-1 ring-white/10 h-[calc(100vh-1.5rem)] w-60 shrink-0 flex-col overflow-hidden rounded-3xl bg-ink p-4 text-white shadow-[0_24px_48px_-24px_rgb(10_8_30/0.6)] md:flex">
        <span aria-hidden="true" className="pointer-events-none absolute -left-16 -top-16 size-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="sb-head relative mb-5 flex items-center justify-between gap-1">
          {brand}
          <SidebarToggle />
        </div>
        <div className="relative flex-1 overflow-y-auto">
          {sidebarTop}
          <SideNav items={nav} />
        </div>
        <div className="relative mt-3 border-t border-white/10 pt-3">
          <ThemeSwitcher className="sb-theme mb-3 px-1" />
        </div>
        <div className="relative flex items-center gap-2 text-xs text-white/60">
          <span title={session.user.name || session.user.email} className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 font-medium text-white">
            {(session.user.name || session.user.email).slice(0, 1).toUpperCase()}
          </span>
          <span className="sb-label min-w-0 flex-1 truncate">{session.user.name || session.user.email}</span>
          <form action="/logout" method="post" className="sb-label">
            <button className="rounded-full px-2 py-1 hover:bg-white/10 hover:text-white">Log out</button>
          </form>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {session.impersonatorUserId ? (
          <div className="flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900">
            You are signed in as <strong>{session.user.email}</strong>.
            <form action={stopImpersonating}>
              <button className="font-medium underline">Return to your account</button>
            </form>
          </div>
        ) : null}
        <header className="flex h-14 items-center justify-between px-4 md:justify-end md:px-8">
          <div className="flex min-w-0 items-center md:hidden">
            <MobileNav items={nav} top={sidebarTop} />
            <Link href="/app" className="flex min-w-0 items-center gap-2 font-display font-semibold">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- arbitrary reseller-hosted logo
                <img src={logo} alt="" className="size-7 rounded-lg bg-white/90 object-contain p-0.5" />
              ) : (
                <span className="grid size-7 place-items-center rounded-lg bg-brand text-xs text-white">{session.whitelabel.name.slice(0, 1)}</span>
              )}
              <span className="truncate">{session.whitelabel.name}</span>
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-4 text-sm">
            {topRight}
            <ThemeSwitcher className="md:hidden" />
            <form action="/logout" method="post" className="md:hidden">
              <button className="text-muted hover:text-foreground">Log out</button>
            </form>
          </div>
        </header>
        <main id="main" className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
