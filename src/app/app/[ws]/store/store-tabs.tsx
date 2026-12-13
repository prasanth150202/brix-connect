"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function StoreTabs({ base }: { base: string }) {
  const path = usePathname();
  const tabs = [
    { href: base, label: "Orders", on: path === base || path.startsWith(`${base}/orders`) },
    { href: `${base}/products`, label: "Products", on: path.startsWith(`${base}/products`) },
    { href: `${base}/settings`, label: "Store settings", on: path.startsWith(`${base}/settings`) },
  ];
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto rounded-full border border-border bg-surface p-1 card-shadow sm:w-fit" aria-label="Store">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.on ? "page" : undefined}
          className={
            "whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition " +
            (t.on ? "bg-brand font-medium text-white" : "text-muted hover:text-foreground")
          }
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
