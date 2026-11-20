import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "@/lib/crypto";

export type AiSettings = typeof schema.aiSettings.$inferSelect;
export type Turn = { role: "user" | "assistant"; text: string };
export type AiResult = { ok: true; text: string } | { ok: false; error: string };

/** Claude models offered in the AI Center. */
export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (most capable)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (balanced)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest, lowest cost)" },
] as const;

/**
 * Models that support Anthropic's server-side refusal fallback: if the chosen model
 * declines a request, the API re-runs it on a suitable fallback model in the same call.
 */
const SERVER_FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

const HISTORY_LIMIT = 20;

export async function getAiSettings(workspaceId: number): Promise<AiSettings | null> {
  const [s] = await db.select().from(schema.aiSettings).where(eq(schema.aiSettings.workspaceId, workspaceId));
  return s ?? null;
}

/** The business's assistant prompt. Kept stable per workspace so providers can cache it. */
export function systemPrompt(businessName: string, s: Pick<AiSettings, "instructions" | "knowledge">): string {
  const parts = [
    `You are the customer chat assistant for ${businessName}. You talk to customers over messaging apps such as WhatsApp, Instagram and website chat.`,
    "Reply in the customer's language. Keep replies short (usually one to four sentences) and in plain text: no markdown headings, tables or bold text, because most messaging apps show them as raw symbols.",
    "Only state facts about the business that appear in the business information below. If the answer isn't there, say you don't know and offer to connect the customer with a team member. Never invent prices, stock, delivery times or policies.",
  ];
  if (s.instructions.trim()) parts.push(`## Instructions from the business\n${s.instructions.trim()}`);
  if (s.knowledge.trim()) parts.push(`## Business information\n${s.knowledge.trim()}`);
  return parts.join("\n\n");
}

/** Recent conversation as alternating user/assistant turns, starting with the customer. */
export async function conversationHistory(conversationId: number): Promise<Turn[]> {
  const rows = await db
    .select({ direction: schema.messages.direction, content: schema.messages.content })
    .from(schema.messages)
    .where(and(eq(schema.messages.conversationId, conversationId), ne(schema.messages.senderType, "system")))
    .orderBy(desc(schema.messages.id))
    .limit(HISTORY_LIMIT);

  const turns: Turn[] = [];
  for (const r of rows.reverse()) {
    const c = r.content;
    const text = (c.text ?? c.caption ?? (c.type !== "text" ? `[${c.type}]` : "")).trim();
    if (!text) continue;
    const role = r.direction === "in" ? "user" : "assistant";
    const last = turns.at(-1);
    if (last?.role === role) last.text += `\n${text}`;
    else turns.push({ role, text });
  }
  while (turns[0]?.role === "assistant") turns.shift();
  return turns;
}

/** Generate one reply with the workspace's own provider and key. */
export async function generateReply(settings: AiSettings, system: string, history: Turn[]): Promise<AiResult> {
  if (!history.length) return { ok: false, error: "Nothing to reply to" };
  let apiKey: string;
  try {
    apiKey = decrypt(settings.apiKey);
  } catch {
    return { ok: false, error: "The saved API key can't be read; enter it again in the AI Center." };
  }
  switch (settings.provider) {
    case "anthropic":
      return claudeReply(apiKey, settings.model, system, history);
    case "openai":
      return openAiReply(apiKey, settings.model, system, history);
    case "gemini":
      return geminiReply(apiKey, settings.model, system, history);
  }
}

/* ---------------- Claude (official SDK) ---------------- */

async function claudeReply(apiKey: string, model: string, system: string, history: Turn[]): Promise<AiResult> {
  // The customer's own key; authToken: null stops the SDK picking up any platform credentials from env.
  const client = new Anthropic({
    apiKey,
    authToken: null,
    baseURL: process.env.ANTHROPIC_API_BASE || undefined,
    timeout: 60_000,
    maxRetries: 2,
  });
  const useFallback = SERVER_FALLBACK_MODELS.has(model);
  try {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      system,
      messages: history.map((t) => ({ role: t.role, content: t.text })),
      // The system prompt is identical for every reply in a workspace: cache it.
      cache_control: { type: "ephemeral" },
      // Short chat replies: medium effort keeps latency reasonable on all three models.
      output_config: { effort: "medium" },
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    if (response.stop_reason === "refusal") return { ok: false, error: "The AI declined to answer this message." };
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    return text ? { ok: true, text } : { ok: false, error: `Empty reply (stop reason: ${response.stop_reason})` };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: "Claude rejected the API key." };
    if (error instanceof Anthropic.PermissionDeniedError) return { ok: false, error: "This API key can't use that model." };
    if (error instanceof Anthropic.NotFoundError) return { ok: false, error: `Unknown Claude model "${model}".` };
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: "Claude rate limit reached; try again shortly." };
    if (error instanceof Anthropic.APIError) return { ok: false, error: `Claude API error ${error.status ?? ""}: ${error.message}`.trim() };
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/* ---------------- OpenAI and Gemini (HTTP) ---------------- */

async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { res, data };
}

async function openAiReply(apiKey: string, model: string, system: string, history: Turn[]): Promise<AiResult> {
  try {
    const { res, data } = await postJson(
      `${process.env.OPENAI_API_BASE || "https://api.openai.com/v1"}/chat/completions`,
      { authorization: `Bearer ${apiKey}` },
      { model, messages: [{ role: "system", content: system }, ...history.map((t) => ({ role: t.role, content: t.text }))] },
    );
    if (!res.ok) return { ok: false, error: `OpenAI error ${res.status}: ${(data?.error as { message?: string })?.message ?? res.statusText}` };
    const text = ((data?.choices as { message?: { content?: string } }[])?.[0]?.message?.content ?? "").trim();
    return text ? { ok: true, text } : { ok: false, error: "OpenAI returned an empty reply." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function geminiReply(apiKey: string, model: string, system: string, history: Turn[]): Promise<AiResult> {
  try {
    const { res, data } = await postJson(
      `${process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta"}/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": apiKey },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: history.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
      },
    );
    if (!res.ok) return { ok: false, error: `Gemini error ${res.status}: ${(data?.error as { message?: string })?.message ?? res.statusText}` };
    const parts = (data?.candidates as { content?: { parts?: { text?: string }[] } }[])?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => p.text ?? "").join("").trim();
    return text ? { ok: true, text } : { ok: false, error: "Gemini returned an empty reply." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
