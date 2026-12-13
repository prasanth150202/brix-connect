"use client";

import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  Background,
  Controls,
  MiniMap,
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
import { outputHandles, type FlowGraph, type FlowNode, type NodeType } from "@/lib/flows/types";
import { publishFlow, renameFlow, saveDraft, setFlowInInbox } from "../actions";
import { NODE_META, flowType, nodeTypes, rfType, type RFNode } from "./nodes";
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

function Editor(props: Props) {
  const initial = useMemo(() => toRF(props.initialGraph), [props.initialGraph]);
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState(props.name);
  const [version, setVersion] = useState(props.publishedVersion);
  const [inInbox, setInInbox] = useState(props.inInbox);
  const [status, setStatus] = useState<{ tone: "ok" | "error" | "info"; text: string; problems?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const { screenToFlowPosition } = useReactFlow();
  const canvas = useRef<HTMLDivElement>(null);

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

  const save = useCallback(
    (publish: boolean) => {
      if (props.readOnly) return;
      setStatus({ tone: "info", text: publish ? "Publishing…" : "Saving…" });
      start(async () => {
        const snapshot = JSON.stringify(graph);
        const r = publish ? await publishFlow(props.wsId, props.flowId, graph) : await saveDraft(props.wsId, props.flowId, graph);
        if (!r.ok) return setStatus({ tone: "error", text: r.error, problems: r.problems });
        setSavedSnapshot(snapshot);
        if (publish && r.version) setVersion(r.version);
        setStatus({ tone: "ok", text: publish ? `Published v${r.version}. It's live now.` : "Draft saved." });
      });
    },
    [graph, props.flowId, props.readOnly, props.wsId],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        save(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      const handle = c.sourceHandle ?? "next";
      // One connection per output: replace whatever that output pointed to.
      setEdges((eds) =>
        addEdge(
          { ...c, sourceHandle: handle, id: newId("e") },
          eds.filter((e) => !(e.source === c.source && (e.sourceHandle ?? "next") === handle)),
        ),
      );
    },
    [setEdges],
  );

  const addNode = (type: Exclude<NodeType, "start">) => {
    const rect = canvas.current?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2 - 128, y: rect.top + rect.height / 2 - 60 })
      : { x: 0, y: 0 };
    const offset = (nodes.length % 5) * 24;
    const node = { id: newId("n"), type: rfType(type), position: { x: center.x + offset, y: center.y + offset }, data: blankData(type), deletable: true } as RFNode;
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
    setSelectedId(node.id);
  };

  const updateNodeData = (id: string, data: FlowNode["data"]) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? ({ ...n, data } as RFNode) : n)));
    // Drop connections from outputs that no longer exist (e.g. a removed button).
    const node = graph.nodes.find((n) => n.id === id);
    if (node) {
      const handles = outputHandles({ ...node, data } as FlowNode);
      setEdges((eds) => eds.filter((e) => e.source !== id || handles.includes(e.sourceHandle ?? "next")));
    }
  };

  const deleteNode = (id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setSelectedId(null);
  };

  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;

  return (
    <div className="card-shadow flex h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border sm:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-7.5rem)]">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2">
        <Link href={`/app/${props.wsId}/flows`} className="text-sm text-muted hover:text-foreground">
          ← Flows
        </Link>
        <input
          aria-label="Flow name"
          value={name}
          disabled={props.readOnly}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== props.name && start(async () => void (await renameFlow(props.wsId, props.flowId, name)))}
          className="min-w-0 rounded-md border border-transparent px-2 py-1 font-semibold hover:border-border focus:border-brand focus:outline-none"
        />
        <span className="text-xs text-muted">{version ? `Live: v${version}` : "Not published"}</span>
        {dirty ? <span className="text-xs text-amber-700">Unsaved changes</span> : null}
        <div className="ml-auto flex items-center gap-3">
          {!props.readOnly ? (
            <>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={inInbox}
                  onChange={(e) => {
                    setInInbox(e.target.checked);
                    start(async () => void (await setFlowInInbox(props.wsId, props.flowId, e.target.checked)));
                  }}
                />
                Show in inbox
              </label>
              <button
                onClick={() => save(false)}
                disabled={pending || !dirty}
                className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                Save draft
              </button>
              <button onClick={() => save(true)} disabled={pending} className="btn-shine rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                Publish
              </button>
            </>
          ) : (
            <span className="text-xs text-muted">View only</span>
          )}
        </div>
      </div>
      {status ? (
        <div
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

      <div className="flex min-h-0 flex-1">
        <div ref={canvas} className="min-w-0 flex-1 select-none">
          <ReactFlow<RFNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectionChange={({ nodes: sel }) => setSelectedId(sel.length === 1 ? sel[0].id : null)}
            nodesDraggable={!props.readOnly}
            nodesConnectable={!props.readOnly}
            elementsSelectable
            deleteKeyCode={props.readOnly ? null : ["Backspace", "Delete"]}
            defaultEdgeOptions={{ type: "smoothstep", style: { strokeWidth: 2 } }}
            forceColorMode="light"
            fitView
            fitViewOptions={{ maxZoom: 1, padding: 0.3 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} color="var(--gray-300)" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable className="!hidden md:!block" />
            {!props.readOnly ? (
              <Panel position="top-left" className="flex gap-1.5 rounded-lg border border-gray-200 bg-surface p-1.5 shadow-sm">
                {(["message", "input", "condition", "action", "delay", "ai", "booking", ...(props.refs.store ? (["products", "checkout"] as const) : [])] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => addNode(t)}
                    className="rounded-md px-2.5 py-1.5 text-xs font-medium hover:bg-gray-100"
                    style={{ color: NODE_META[t].color }}
                  >
                    + {NODE_META[t].label}
                  </button>
                ))}
              </Panel>
            ) : null}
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
        ) : (
          <aside className="hidden w-72 shrink-0 border-l border-gray-200 bg-surface p-5 text-sm text-muted lg:block">
            <p className="font-medium text-foreground">How to build</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Add steps from the toolbar.</li>
              <li>Drag from a step&apos;s right-hand dot to another step to connect them.</li>
              <li>Click a step to edit it here.</li>
              <li>Save a draft any time; Publish makes it live.</li>
            </ol>
            <p className="mt-3">Select a connection and press Delete to remove it.</p>
          </aside>
        )}
      </div>
    </div>
  );
}
