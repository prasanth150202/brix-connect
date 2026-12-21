"use client";

import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  Background,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import { tidyLayout } from "@/lib/flows/layout";
import { outputHandles, type FlowGraph, type FlowNode, type NodeType } from "@/lib/flows/types";
import { publishFlow, renameFlow, saveAsCopy, saveDraft, setFlowInInbox } from "../actions";
import { flowType, nodeTypes, rfType, type RFNode } from "./nodes";
import { DRAG_TYPE, Palette } from "./palette";
import { NodePanel, newId, type Refs } from "./panel";

type Props = {
  wsId: string;
  flowId: number;
  name: string;
  publishedVersion: number;
  inInbox: boolean;
  readOnly: boolean;
  initialGraph: FlowGraph;
  tagSuggestions: string[];
  fieldSuggestions: string[];
  refs: Refs;
};

const toRF = (g: FlowGraph) => ({
  nodes: g.nodes.map((n) => ({ id: n.id, type: rfType(n.type), position: n.position, data: n.data, deletable: n.type !== "start" })) as RFNode[],
  edges: g.edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle, target: e.target })) as Edge[],
});

const fromRF = (nodes: RFNode[], edges: Edge[]): FlowGraph => ({
  version: 1,
  nodes: nodes.map((n) => ({ id: n.id, type: flowType(n.type), position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: n.data }) as FlowNode),
  edges: edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? "next", target: e.target })),
});

function blankData(type: Exclude<NodeType, "start">): FlowNode["data"] {
  switch (type) {
    case "message":
      return { blocks: [{ type: "text", text: "" }], buttons: [] };
    case "input":
      return { prompt: "", saveTo: "", validation: "text", retryText: "Sorry, that doesn't look right. Please try again." };
    case "condition":
      return { match: "all", rules: [{ subject: "tag", op: "has", value: "" }] };
    case "action":
      return { actions: [{ type: "add_tag", tag: "" }] };
    case "delay":
      return { amount: 1, unit: "days" };
    case "ai":
      return { instruction: "" };
    case "template":
      return { name: "", language: "", params: [], header: "", buttonParams: [] };
    case "booking":
      return { calendarId: 0, text: "Pick a time that suits you:" };
    case "products":
      return { text: "Here's what we have:", categoryId: 0 };
    case "checkout":
      return { note: "" };
  }
}

export function FlowEditor(props: Props) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

/** "How to build" is shown until closed; the choice is remembered in localStorage. */
const HELP_KEY = "flowHelpClosed";
const helpListeners = new Set<() => void>();
const subscribeHelp = (cb: () => void) => {
  helpListeners.add(cb);
  return () => void helpListeners.delete(cb);
};
const helpClosed = () => {
  try {
    return localStorage.getItem(HELP_KEY) === "1";
  } catch {
    return false;
  }
};
const closeHelp = () => {
  try {
    localStorage.setItem(HELP_KEY, "1");
  } catch {}
  helpListeners.forEach((l) => l());
};

type Snap = { nodes: RFNode[]; edges: Edge[] };
const HISTORY_LIMIT = 60;

const iconBtn =
  "grid size-9 place-items-center rounded-xl text-foreground transition hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Editor(props: Props) {
  const initial = useMemo(() => toRF(props.initialGraph), [props.initialGraph]);
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"process" | "settings">("process");
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [saveMenu, setSaveMenu] = useState(false);
  const [name, setName] = useState(props.name);
  const [version, setVersion] = useState(props.publishedVersion);
  const [inInbox, setInInbox] = useState(props.inInbox);
  const [status, setStatus] = useState<{ tone: "ok" | "error" | "info"; text: string; problems?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const { screenToFlowPosition, fitView, zoomIn, zoomOut, getZoom } = useReactFlow();
  const canvas = useRef<HTMLDivElement>(null);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const helpHidden = useSyncExternalStore(subscribeHelp, helpClosed, () => true);

  // Undo / redo: snapshots of the canvas taken just before each change.
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const lastTyped = useRef(0);
  const [depth, setDepth] = useState({ past: 0, future: 0 });
  const syncDepth = () => setDepth({ past: past.current.length, future: future.current.length });
  const snapshot = () => {
    past.current.push({ nodes, edges });
    if (past.current.length > HISTORY_LIMIT) past.current.shift();
    future.current = [];
    syncDepth();
  };
  const restore = (s: Snap) => {
    setNodes(s.nodes.map((n) => ({ ...n, selected: false })));
    setEdges(s.edges);
    setSelectedId(null);
    syncDepth();
  };
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push({ nodes, edges });
    restore(prev);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push({ nodes, edges });
    restore(next);
  };

  // The canvas width changes when the steps panel opens or closes, so frame the flow again.
  useEffect(() => {
    const t = setTimeout(() => fitView({ maxZoom: 1, padding: 0.2 }), 60);
    return () => clearTimeout(t);
  }, [paletteOpen, tab, fitView]);

  const graph = useMemo(() => fromRF(nodes, edges), [nodes, edges]);
  const serialized = JSON.stringify(graph);
  const [savedSnapshot, setSavedSnapshot] = useState(serialized);
  const dirty = serialized !== savedSnapshot;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (!saveMenu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !saveMenuRef.current?.contains(e.target as Node)) setSaveMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [saveMenu]);

  const save = useCallback(
    (publish: boolean) => {
      if (props.readOnly) return;
      setSaveMenu(false);
      setStatus({ tone: "info", text: publish ? "Publishing…" : "Saving…" });
      start(async () => {
        const snap = JSON.stringify(graph);
        const r = publish ? await publishFlow(props.wsId, props.flowId, graph) : await saveDraft(props.wsId, props.flowId, graph);
        if (!r.ok) return setStatus({ tone: "error", text: r.error, problems: r.problems });
        setSavedSnapshot(snap);
        if (publish && r.version) setVersion(r.version);
        setStatus({ tone: "ok", text: publish ? `Published v${r.version}. It's live now.` : "Draft saved." });
      });
    },
    [graph, props.flowId, props.readOnly, props.wsId],
  );

  const copy = () => {
    setSaveMenu(false);
    setStatus({ tone: "info", text: "Making a copy…" });
    start(async () => {
      // On success the server redirects to the copy, so only a failure comes back here.
      const r = await saveAsCopy(props.wsId, props.flowId, graph);
      if (r && !r.ok) setStatus({ tone: "error", text: r.error });
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(input|textarea|select)$/i.test(e.target.tagName));
      if (key === "s") {
        e.preventDefault();
        save(false);
      } else if (!typing && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (!typing && key === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // undo/redo read the latest nodes and edges, so rebind whenever they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save, nodes, edges]);

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      snapshot();
      const handle = c.sourceHandle ?? "next";
      // One connection per output: replace whatever that output pointed to.
      setEdges((eds) =>
        addEdge(
          { ...c, sourceHandle: handle, id: newId("e") },
          eds.filter((e) => !(e.source === c.source && (e.sourceHandle ?? "next") === handle)),
        ),
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setEdges, nodes, edges],
  );

  const placeNode = (type: Exclude<NodeType, "start">, at?: { x: number; y: number }) => {
    snapshot();
    const rect = canvas.current?.getBoundingClientRect();
    const center = rect ? screenToFlowPosition({ x: rect.left + rect.width / 2 - 128, y: rect.top + rect.height / 2 - 60 }) : { x: 0, y: 0 };
    const offset = at ? 0 : (nodes.length % 5) * 24;
    const position = at ?? { x: center.x + offset, y: center.y + offset };
    const node = { id: newId("n"), type: rfType(type), position, data: blankData(type), deletable: true } as RFNode;
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
    setSelectedId(node.id);
  };

  const updateNodeData = (id: string, data: FlowNode["data"]) => {
    // One undo step per burst of typing rather than one per keystroke.
    if (Date.now() - lastTyped.current > 1000) snapshot();
    lastTyped.current = Date.now();
    setNodes((ns) => ns.map((n) => (n.id === id ? ({ ...n, data } as RFNode) : n)));
    // Drop connections from outputs that no longer exist (e.g. a removed button).
    const node = graph.nodes.find((n) => n.id === id);
    if (node) {
      const handles = outputHandles({ ...node, data } as FlowNode);
      setEdges((eds) => eds.filter((e) => e.source !== id || handles.includes(e.sourceHandle ?? "next")));
    }
  };

  const deleteNode = (id: string) => {
    snapshot();
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setSelectedId(null);
  };

  const tidy = () => {
    snapshot();
    const positions = tidyLayout(
      nodes.map((n) => ({ id: n.id, height: n.measured?.height ?? 160 })),
      edges,
      "start",
    );
    setNodes((ns) => ns.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position })));
    requestAnimationFrame(() => fitView({ maxZoom: 1, padding: 0.2, duration: 250 }));
  };

  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;
  const hiddenSteps: Exclude<NodeType, "start">[] = props.refs.store ? [] : ["products", "checkout"];

  return (
    <div className="card-shadow flex h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border sm:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-7.5rem)]">
      {/* Top bar */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-border bg-surface px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={`/app/${props.wsId}/flows`} aria-label="Back to flows" className={iconBtn}>
            <Icon d="M19 12H5M11 6l-6 6 6 6" />
          </Link>
          <input
            aria-label="Flow name"
            value={name}
            disabled={props.readOnly}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== props.name && start(async () => void (await renameFlow(props.wsId, props.flowId, name)))}
            className="min-w-0 max-w-64 rounded-lg border border-border bg-field px-2.5 py-1.5 text-sm font-semibold focus:border-brand focus:outline-none"
          />
          <span className="hidden whitespace-nowrap text-xs text-muted md:inline">{version ? `Live: v${version}` : "Not published"}</span>
          {dirty ? <span className="hidden whitespace-nowrap text-xs text-amber-700 md:inline">Unsaved changes</span> : null}
        </div>

        <div role="tablist" aria-label="Flow sections" className="flex items-center gap-1">
          {(["process", "settings"] as const).map((t, i) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`border-b-2 px-3 py-2 text-sm transition ${tab === t ? "border-brand font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
            >
              <span className="mr-1.5 hidden text-xs opacity-60 sm:inline">0{i + 1}</span>
              {t === "process" ? "Process" : "Settings"}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-end gap-1.5">
          {!props.readOnly ? (
            <>
              <button type="button" aria-label="Undo" title="Undo (Ctrl/⌘ Z)" disabled={!depth.past} onClick={undo} className={iconBtn}>
                <Icon d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
              </button>
              <button type="button" aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)" disabled={!depth.future} onClick={redo} className={iconBtn}>
                <Icon d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
              </button>
              <div ref={saveMenuRef} className="relative ml-1">
                <div className="btn-shine flex overflow-hidden rounded-full bg-brand text-sm font-medium text-white">
                  <button onClick={() => save(false)} disabled={pending} className="px-4 py-1.5 hover:brightness-110 disabled:opacity-60">
                    {pending ? "Working…" : "Save"}
                  </button>
                  <button
                    aria-label="More save options"
                    aria-haspopup="menu"
                    aria-expanded={saveMenu}
                    onClick={() => setSaveMenu((o) => !o)}
                    className="border-l border-white/25 px-2.5 hover:brightness-110"
                  >
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                </div>
                {saveMenu ? (
                  <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-60 rounded-2xl border border-border bg-surface p-1.5 text-sm shadow-2xl">
                    {[
                      { label: "Save without publishing", hint: "Keep it as a draft", run: () => save(false), d: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" },
                      { label: "Save and publish", hint: "Make this version live", run: () => save(true), d: "M12 16V4M7 9l5-5 5 5M4 20h16" },
                      { label: "Save as a copy", hint: "Open it as a new flow", run: copy, d: "M8 8h12v12H8zM16 8V4H4v12h4" },
                    ].map((m) => (
                      <button key={m.label} role="menuitem" onClick={m.run} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-gray-100">
                        <span className="text-brand">
                          <Icon d={m.d} />
                        </span>
                        <span>
                          <span className="block font-medium">{m.label}</span>
                          <span className="block text-xs text-muted">{m.hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <span className="text-xs text-muted">View only</span>
          )}
        </div>
      </div>
      {status ? (
        <div
          role="status"
          className={`px-4 py-2 text-sm ${status.tone === "error" ? "bg-red-50 text-red-800" : status.tone === "ok" ? "bg-green-50 text-green-800" : "bg-gray-50 text-muted"}`}
        >
          {status.text}
          {status.problems?.length ? (
            <ul className="mt-1 list-disc pl-5">
              {status.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {tab === "settings" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-xl space-y-6">
            <section className="card-shadow rounded-2xl border border-border bg-surface p-5">
              <h2 className="font-semibold">Where this flow runs</h2>
              <label className="mt-3 flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={inInbox}
                  disabled={props.readOnly}
                  onChange={(e) => {
                    setInInbox(e.target.checked);
                    start(async () => void (await setFlowInInbox(props.wsId, props.flowId, e.target.checked)));
                  }}
                />
                <span>
                  <span className="block font-medium">Show in inbox</span>
                  <span className="text-muted">Agents can send this flow to a customer from a conversation.</span>
                </span>
              </label>
              <p className="mt-4 text-sm text-muted">
                Keywords that start the flow, and whether it is the welcome or fallback flow, are set on the <strong>Start</strong> step and in the account Settings.
              </p>
            </section>
            <section className="card-shadow rounded-2xl border border-border bg-surface p-5 text-sm">
              <h2 className="font-semibold">Version</h2>
              <p className="mt-2 text-muted">{version ? `Version ${version} is live.` : "Not published yet. Customers only see published flows."}{dirty ? " You have unsaved changes." : ""}</p>
            </section>
          </div>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1">
          {/* Left: add a step */}
          {!props.readOnly && paletteOpen ? (
            <aside aria-label="Add a step" className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface sm:flex">
              <Palette onAdd={(t) => placeNode(t)} hidden={hiddenSteps} />
            </aside>
          ) : null}
          {!props.readOnly ? (
            <button
              type="button"
              aria-label={paletteOpen ? "Hide steps panel" : "Show steps panel"}
              aria-expanded={paletteOpen}
              onClick={() => setPaletteOpen((o) => !o)}
              className="absolute top-4 z-10 hidden h-12 w-5 -translate-x-px place-items-center rounded-r-lg border border-l-0 border-border bg-surface text-muted shadow-sm hover:text-foreground sm:grid"
              style={{ left: paletteOpen ? "15rem" : 0 }}
            >
              <svg viewBox="0 0 24 24" className={`size-4 transition ${paletteOpen ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
          ) : null}

          <div
            ref={canvas}
            className="min-w-0 flex-1 select-none"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG_TYPE)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={(e) => {
              const type = e.dataTransfer.getData(DRAG_TYPE) as Exclude<NodeType, "start">;
              if (!type || props.readOnly) return;
              e.preventDefault();
              const p = screenToFlowPosition({ x: e.clientX - 128, y: e.clientY - 24 });
              placeNode(type, { x: Math.round(p.x), y: Math.round(p.y) });
            }}
          >
            <ReactFlow<RFNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeDragStart={snapshot}
              onBeforeDelete={async () => {
                snapshot();
                return true;
              }}
              onMove={(_, v) => setZoom(Math.round(v.zoom * 100))}
              onSelectionChange={({ nodes: sel }) => setSelectedId(sel.length === 1 ? sel[0].id : null)}
              nodesDraggable={!props.readOnly}
              nodesConnectable={!props.readOnly}
              elementsSelectable
              deleteKeyCode={props.readOnly ? null : ["Backspace", "Delete"]}
              defaultEdgeOptions={{ type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: "var(--gray-400)" } }}
              fitView
              fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={24} size={1.5} color="var(--gray-300)" />
              <Panel position="bottom-left" className="flex items-center gap-0.5 rounded-2xl border border-border bg-surface p-1 shadow-sm">
                <button type="button" aria-label="Fit to screen" title="Fit to screen" onClick={() => fitView({ maxZoom: 1, padding: 0.2, duration: 250 })} className={iconBtn}>
                  <Icon d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
                </button>
                {!props.readOnly ? (
                  <button type="button" aria-label="Tidy up" title="Tidy up: line the steps up left to right" onClick={tidy} className={iconBtn}>
                    <Icon d="M5 5h5v5H5zM14 5h5v5h-5zM9.5 12.5v2a2 2 0 0 0 2 2H17M5 16h5v5H5z" />
                  </button>
                ) : null}
                <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomIn({ duration: 150 })} className={iconBtn}>
                  <Icon d="M12 5v14M5 12h14" />
                </button>
                <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomOut({ duration: 150 })} className={iconBtn}>
                  <Icon d="M5 12h14" />
                </button>
                <span className="w-12 text-center text-xs tabular-nums text-muted" aria-label="Zoom level">
                  {zoom || Math.round(getZoom() * 100)}%
                </span>
              </Panel>
            </ReactFlow>
          </div>
          {selected ? (
            <NodePanel
              key={selected.id}
              node={selected}
              readOnly={props.readOnly}
              tagSuggestions={props.tagSuggestions}
              fieldSuggestions={props.fieldSuggestions}
              refs={props.refs}
              onChange={(data) => updateNodeData(selected.id, data)}
              onDelete={() => deleteNode(selected.id)}
            />
          ) : helpHidden ? null : (
            <aside className="relative hidden w-72 shrink-0 border-l border-border bg-surface p-5 text-sm text-muted lg:block">
              <button type="button" aria-label="Close how to build" title="Close" onClick={closeHelp} className="absolute right-3 top-3 grid size-7 place-items-center rounded-lg text-muted hover:bg-gray-100 hover:text-foreground">
                <Icon d="M6 6l12 12M18 6L6 18" />
              </button>
              <p className="font-medium text-foreground">How to build</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                <li>Add steps from the panel on the left.</li>
                <li>Drag from a step&apos;s right-hand dot to another step to connect them.</li>
                <li>Click a step to edit it here.</li>
                <li>Save a draft any time; Publish makes it live.</li>
              </ol>
              <p className="mt-3">Select a connection and press Delete to remove it.</p>
            </aside>
          )}
        </div>
      )}

      {/* Phones: the palette is a strip above the canvas */}
      {!props.readOnly && tab === "process" ? (
        <div className="flex gap-1.5 overflow-x-auto border-t border-border bg-surface p-2 sm:hidden">
          {(["message", "template", "input", "condition", "action", "delay", "ai", "booking", ...(props.refs.store ? (["products", "checkout"] as const) : [])] as const).map((t) => (
            <button key={t} onClick={() => placeNode(t)} className="whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium">
              + {t}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
