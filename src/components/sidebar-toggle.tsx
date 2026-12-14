"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sidebar"] });
  return () => obs.disconnect();
}
const collapsed = () => document.documentElement.dataset.sidebar === "collapsed";

/** Collapses the desktop sidebar to an icon rail. The choice is kept in localStorage and applied before paint by the root layout's script. */
export function SidebarToggle({ className = "" }: { className?: string }) {
  const isCollapsed = useSyncExternalStore(subscribe, collapsed, () => false);
  return (
    <button
      type="button"
      aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-pressed={isCollapsed}
      title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
      onClick={() => {
        const next = isCollapsed ? "" : "collapsed";
        if (next) document.documentElement.dataset.sidebar = next;
        else delete document.documentElement.dataset.sidebar;
        try {
          localStorage.setItem("sidebar", next);
        } catch {}
      }}
      className={`grid size-8 shrink-0 place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-accent ${className}`}
    >
      <svg viewBox="0 0 24 24" className={`size-[18px] transition ${isCollapsed ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5h16v14H4zM9 5v14M16 9l-3 3 3 3" />
      </svg>
    </button>
  );
}
