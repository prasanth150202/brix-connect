"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SideNav({ items }: { items: { href: string; label: string; exact?: boolean }[] }) {
  const path = usePathname();
  return (
    <nav className="space-y-0.5">
      {items.map((i) => {
        const on = i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            className={
              "block rounded-md px-3 py-2 text-sm " +
              (on ? "bg-brand/10 font-medium text-brand" : "text-foreground hover:bg-gray-100")
            }
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
