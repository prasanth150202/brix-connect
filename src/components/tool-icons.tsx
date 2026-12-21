import { PATHS } from "./nav-icons";

/** 24×24 stroke icons for the cards on the Tools page, keyed by tool. Same style as the sidebar icons. */
const TOOL_PATHS: Record<string, string> = {
  sequences: "M4 6h10M4 12h7M4 18h5M17 8v9m0 0-3-3m3 3 3-3",
  broadcasts: PATHS.broadcasts,
  "whatsapp-templates": PATHS["whatsapp-templates"],
  keywords: "M5 9h14M5 15h14M10 4 8 20M16 4l-2 16",
  ai: PATHS.ai,
  webchat: "M21 12a8 8 0 0 1-8 8H4l2.5-3A8 8 0 1 1 21 12zM9 12h.01M13 12h.01M17 12h.01",
  automations: "M13 2 4 14h7l-1 8 9-12h-7z",
  store: PATHS.store,
  pipelines: PATHS.pipelines,
  "template-store": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7",
  comments: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  "entry-points": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2",
  booking: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  developers: "M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14",
};

export type ToolIconName = keyof typeof TOOL_PATHS;

export function ToolIcon({ name }: { name: ToolIconName }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={TOOL_PATHS[name] ?? PATHS.tools} />
      </svg>
    </span>
  );
}
