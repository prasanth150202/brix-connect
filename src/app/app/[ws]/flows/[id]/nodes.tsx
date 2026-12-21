"use client";

import { useEffect, type ReactNode } from "react";
import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from "@xyflow/react";
import type { FlowNode, NodeType } from "@/lib/flows/types";

/**
 * React Flow node whose `data` is our node's data. React Flow ships built-in
 * "input"/"output"/"default" node types with their own CSS, so our types are
 * prefixed on the canvas (e.g. "bx_input") and un-prefixed when saved.
 */
export type RFNode = Node<FlowNode["data"], string>;
export const rfType = (t: NodeType) => `bx_${t}`;
export const flowType = (t: string | undefined) => (t ?? "").replace(/^bx_/, "") as NodeType;

export const NODE_META: Record<NodeType, { label: string; color: string; hint: string }> = {
  start: { label: "Start", color: "#16a34a", hint: "Where the flow begins" },
  message: { label: "Send message", color: "#2563eb", hint: "Text, images, video, files and buttons" },
  input: { label: "Ask a question", color: "#9333ea", hint: "Save the answer to a field" },
  condition: { label: "Condition", color: "#d97706", hint: "Branch on tags or fields" },
  action: { label: "Actions", color: "#db2777", hint: "Tag, set fields, sequences, hand over" },
  delay: { label: "Wait", color: "#475569", hint: "Pause, then continue later" },
  ai: { label: "AI reply", color: "#0d9488", hint: "Answer with the AI Center's assistant" },
  template: { label: "Send template", color: "#128c7e", hint: "An approved WhatsApp template, for contacts outside the 24-hour window" },
  booking: { label: "Booking link", color: "#0891b2", hint: "Send a personal link to book an appointment" },
  products: { label: "Show products", color: "#ea580c", hint: "Product cards with an Add to cart button" },
  checkout: { label: "Place order", color: "#65a30d", hint: "Turn the contact's cart into an order" },
};

const handleClass = "!size-3.5 !border-2 !border-surface !bg-gray-400";

function Card({ type, selected, children, target = true }: { type: NodeType; selected: boolean; children: ReactNode; target?: boolean }) {
  const meta = NODE_META[type];
  return (
    <div
      className={`w-64 rounded-xl border bg-surface text-xs shadow-sm ${selected ? "ring-2 ring-offset-1" : ""}`}
      style={{ borderColor: selected ? meta.color : "var(--border)", ["--tw-ring-color" as string]: meta.color }}
    >
      {target ? <Handle type="target" position={Position.Left} className={handleClass} /> : null}
      <div className="flex items-center gap-2 rounded-t-xl px-3 py-2 font-semibold text-white" style={{ background: meta.color }}>
        {meta.label}
      </div>
      <div className="space-y-1.5 p-3">{children}</div>
    </div>
  );
}

/** An output with its own handle on the right edge. */
function Output({ id, label, tone = "#6b7280" }: { id: string; label: string; tone?: string }) {
  return (
    <div className="relative flex items-center justify-end gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 font-medium" style={{ color: tone }}>
      {label}
      <Handle type="source" position={Position.Right} id={id} className={handleClass} style={{ right: -20, background: tone }} />
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="italic text-gray-400">{children}</p>;
const clip = (s: string, n = 120) => (s.length > n ? s.slice(0, n) + "…" : s);

function StartNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "start" }>["data"], "start">>) {
  return (
    <Card type="start" selected={selected} target={false}>
      {data.keywords.length ? (
        <p>
          Keywords ({data.match.replace("_", " ")}): <span className="font-medium">{data.keywords.join(", ")}</span>
        </p>
      ) : (
        <Empty>Runs when sent from the inbox or set as welcome/fallback. Add keywords to trigger it from messages.</Empty>
      )}
      <Output id="next" label="Begin" />
    </Card>
  );
}

const BLOCK_ICON = { image: "🖼", video: "🎬", document: "📄", audio: "🎧" } as const;

function MessageNode({ id, data, selected }: NodeProps<Node<Extract<FlowNode, { type: "message" }>["data"], "message">>) {
  const update = useUpdateNodeInternals();
  const handleKey = data.buttons.map((b) => b.id).join(",");
  // Re-measure handles when buttons change. Must not return the call's result:
  // React would treat it as the effect's cleanup function.
  useEffect(() => {
    update(id);
  }, [id, handleKey, update]);
  return (
    <Card type="message" selected={selected}>
      {data.blocks.length === 0 ? <Empty>Empty message. Select to edit.</Empty> : null}
      {data.blocks.map((b, i) =>
        b.type === "text" ? (
          <p key={i} className="whitespace-pre-wrap rounded-md bg-blue-50 px-2 py-1.5 text-gray-800">
            {b.text ? clip(b.text) : <span className="italic text-gray-400">Empty text</span>}
          </p>
        ) : (
          <p key={i} className="truncate rounded-md bg-blue-50 px-2 py-1.5 text-gray-800">
            {BLOCK_ICON[b.type]} {b.url ? clip(b.url, 40) : `${b.type[0].toUpperCase()}${b.type.slice(1)} (no link)`}
          </p>
        ),
      )}
      {data.buttons.length
        ? data.buttons.map((b) => <Output key={b.id} id={b.id} label={b.title || "Button"} tone="#2563eb" />)
        : <Output id="next" label="Continue" />}
    </Card>
  );
}

function InputNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "input" }>["data"], "input">>) {
  return (
    <Card type="input" selected={selected}>
      {data.prompt ? <p className="whitespace-pre-wrap text-gray-800">{clip(data.prompt)}</p> : <Empty>No question yet.</Empty>}
      <p className="text-gray-500">
        Saves {data.validation} to <span className="font-medium text-gray-800">{data.saveTo || "?"}</span>
      </p>
      <Output id="next" label="After answer" />
    </Card>
  );
}

function ConditionNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "condition" }>["data"], "condition">>) {
  return (
    <Card type="condition" selected={selected}>
      {data.rules.length ? (
        <ul className="space-y-0.5 text-gray-700">
          {data.rules.map((r, i) => (
            <li key={i}>
              {i > 0 ? <span className="text-gray-400">{data.match === "all" ? "and " : "or "}</span> : null}
              {r.subject === "tag"
                ? `tag ${r.op === "has" ? "is" : "is not"} “${r.value}”`
                : r.subject === "channel"
                  ? `channel ${r.op === "eq" ? "is" : "is not"} ${r.value}`
                  : `${r.field} ${r.op.replace("_", " ")}${r.op === "is_set" || r.op === "not_set" ? "" : ` “${r.value}”`}`}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No rules yet.</Empty>
      )}
      <Output id="true" label="Matches" tone="#16a34a" />
      <Output id="false" label="Otherwise" tone="#dc2626" />
    </Card>
  );
}

function ActionNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "action" }>["data"], "action">>) {
  return (
    <Card type="action" selected={selected}>
      {data.actions.length ? (
        <ul className="space-y-0.5 text-gray-700">
          {data.actions.map((a, i) => (
            <li key={i}>
              {a.type === "add_tag" && `Add tag “${a.tag}”`}
              {a.type === "remove_tag" && `Remove tag “${a.tag}”`}
              {a.type === "set_field" && `Set ${a.field} = “${clip(a.value, 30)}”`}
              {a.type === "clear_field" && `Clear ${a.field}`}
              {a.type === "handover" && "Hand over to a human"}
              {a.type === "unsubscribe" && "Unsubscribe contact"}
              {a.type === "subscribe_sequence" && "Subscribe to a sequence"}
              {a.type === "unsubscribe_sequence" && "Unsubscribe from a sequence"}
              {a.type === "start_flow" && "Start another flow"}
              {a.type === "move_to_stage" && "Move to a pipeline stage"}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No actions yet.</Empty>
      )}
      <Output id="next" label="Continue" />
    </Card>
  );
}

function DelayNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "delay" }>["data"], "delay">>) {
  return (
    <Card type="delay" selected={selected}>
      <p className="text-gray-700">
        Wait <span className="font-medium">{data.amount} {data.unit}</span>, then continue.
      </p>
      <Output id="next" label="After waiting" />
    </Card>
  );
}

function AiNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "ai" }>["data"], "ai">>) {
  return (
    <Card type="ai" selected={selected}>
      <p className="text-gray-700">Replies to the conversation using the AI Center settings.</p>
      {data.instruction ? <p className="whitespace-pre-wrap rounded-md bg-teal-50 px-2 py-1.5 text-gray-800">{clip(data.instruction)}</p> : null}
      <Output id="next" label="After reply" />
    </Card>
  );
}

function TemplateNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "template" }>["data"], "template">>) {
  return (
    <Card type="template" selected={selected}>
      {data.name ? (
        <p className="text-gray-800">
          <span className="font-medium">{data.name}</span> <span className="text-gray-500">({data.language})</span>
        </p>
      ) : (
        <Empty>No template selected</Empty>
      )}
      <p className="text-gray-500">WhatsApp only</p>
      <Output id="sent" label="Sent" tone="#16a34a" />
      <Output id="failed" label="Not sent" tone="#dc2626" />
    </Card>
  );
}

function BookingNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "booking" }>["data"], "booking">>) {
  return (
    <Card type="booking" selected={selected}>
      <p className="whitespace-pre-wrap text-gray-800">{clip(data.text)}</p>
      <p className="text-gray-500">{data.calendarId ? "+ personal booking link" : <span className="italic text-gray-400">No calendar selected</span>}</p>
      <Output id="next" label="After sending" />
    </Card>
  );
}

function ProductsNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "products" }>["data"], "products">>) {
  return (
    <Card type="products" selected={selected}>
      <p className="whitespace-pre-wrap text-gray-800">{clip(data.text)}</p>
      <p className="text-gray-500">+ up to 10 product cards{data.categoryId ? " from one category" : ""}</p>
      <Output id="next" label="After sending" />
    </Card>
  );
}

function CheckoutNode({ data, selected }: NodeProps<Node<Extract<FlowNode, { type: "checkout" }>["data"], "checkout">>) {
  return (
    <Card type="checkout" selected={selected}>
      <p className="text-gray-700">Places the order for the cart and thanks the customer.</p>
      {data.note ? <p className="whitespace-pre-wrap rounded-md bg-lime-50 px-2 py-1.5 text-gray-800">{clip(data.note)}</p> : null}
      <Output id="next" label="After ordering" />
    </Card>
  );
}

export const nodeTypes = {
  bx_products: ProductsNode,
  bx_checkout: CheckoutNode,
  bx_template: TemplateNode,
  bx_booking: BookingNode,
  bx_delay: DelayNode,
  bx_ai: AiNode,
  bx_start: StartNode,
  bx_message: MessageNode,
  bx_input: InputNode,
  bx_condition: ConditionNode,
  bx_action: ActionNode,
};
