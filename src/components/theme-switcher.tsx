"use client";

import { useSyncExternalStore } from "react";

const THEMES = [
  { id: "light", label: "Light", swatch: "linear-gradient(135deg,#fffdf9 50%,#f3efe7 50%)" },
  { id: "midnight", label: "Midnight", swatch: "linear-gradient(135deg,#121a30 50%,#0a0f1f 50%)" },
  { id: "graphite", label: "Graphite", swatch: "linear-gradient(135deg,#151517 50%,#0b0b0c 50%)" },
] as const;

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}
const current = () => document.documentElement.dataset.theme || "light";

/** Switches the colour theme. The choice is kept in localStorage and applied before paint by a script in the root layout. */
export function ThemeSwitcher({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, current, () => "light");
  return (
    <div role="group" aria-label="Colour theme" className={`flex items-center gap-1 ${className}`}>
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          title={t.label}
          aria-label={`${t.label} theme`}
          aria-pressed={theme === t.id}
          onClick={() => {
            if (t.id === "light") delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = t.id;
            try {
              localStorage.setItem("theme", t.id);
            } catch {}
          }}
          className={`size-6 rounded-full ring-1 ring-inset ring-white/30 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${theme === t.id ? "outline-2 outline-offset-2 outline-accent" : "opacity-70 hover:opacity-100"}`}
          style={{ background: t.swatch }}
        />
      ))}
    </div>
  );
}
