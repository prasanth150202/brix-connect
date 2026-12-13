import Link from "next/link";
import type { ReactNode } from "react";
import { safeUrl } from "@/lib/brand";
import type { Session } from "@/lib/auth";
import { stopImpersonating } from "@/app/session-actions";
import { MobileNav } from "./mobile-nav";
import { SideNav } from "./side-nav";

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
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-lg"
      >
        Skip to content
      </a>
      {session.impersonatorUserId ? (
        <div className="flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          You are signed in as <strong>{session.user.email}</strong>.
          <form action={stopImpersonating}>
            <button className="font-medium underline">Return to your account</button>
          </form>
        </div>
      ) : null}
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4">
        <div className="flex min-w-0 items-center">
          <MobileNav items={nav} top={sidebarTop} />
          <Link href="/app" className="flex min-w-0 items-center gap-2 font-semibold">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- arbitrary reseller-hosted logo
              <img src={logo} alt="" className="h-7 w-7 rounded object-contain" />
            ) : (
              <span className="grid size-7 place-items-center rounded bg-brand text-xs text-white">
                {session.whitelabel.name.slice(0, 1)}
              </span>
            )}
            <span className="truncate">{session.whitelabel.name}</span>
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-4 text-sm">
          {topRight}
          <span className="hidden text-muted sm:inline">{session.user.name || session.user.email}</span>
          <form action="/logout" method="post">
            <button className="text-muted hover:text-foreground">Log out</button>
          </form>
        </div>
      </header>
      <div className="flex flex-1">
        <aside className="hidden w-56 shrink-0 border-r border-border bg-surface p-3 md:block">
          {sidebarTop}
          <SideNav items={nav} />
        </aside>
        <main id="main" className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
