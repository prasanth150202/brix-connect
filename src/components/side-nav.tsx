"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavIcon } from "./nav-icons";

export function SideNav({ items }: { items: { href: string; label: string; exact?: boolean }[] }) {
  const path = usePathname();
  return (
    <nav className="space-y-1">
      {items.map((i) => {
        const on = i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? "page" : undefined}
            title={i.label}
            className={
              "relative flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent " +
              (on
                ? "bg-white/12 font-medium text-white before:absolute before:left-0 before:top-1/2 before:h-4 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-accent"
                : "text-white/65 hover:bg-white/8 hover:text-white")
            }
          >
            <NavIcon href={i.href} />
            <span className="sb-label truncate">{i.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
