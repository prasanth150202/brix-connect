import type { Metadata } from "next";
import { canManage, requireWorkspace } from "@/lib/auth";
import { CLAUDE_MODELS, getAiSettings } from "@/lib/ai";
import { decrypt } from "@/lib/crypto";
import { Card, PageHeader } from "@/components/ui";
import { removeAiSettings } from "./actions";
import { AiForm, AiTester } from "./ai-form";

export const metadata: Metadata = { title: "AI Center" };

export default async function AiPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const manage = canManage(role);
  const settings = await getAiSettings(workspace.id);
  let keyHint: string | null = null;
  if (settings) {
    try {
      keyHint = `•••• ${decrypt(settings.apiKey).slice(-4)}`;
    } catch {
      keyHint = "unreadable — enter it again";
    }
  }
  const wsId = String(workspace.id);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="AI Center"
        description="Answer customers with AI trained on your business information, using your own OpenAI, Claude or Gemini account."
      />
      <Card>
        <AiForm
          wsId={wsId}
          disabled={!manage}
          claudeModels={CLAUDE_MODELS.map((m) => ({ id: m.id, label: m.label }))}
          keyHint={keyHint}
          initial={{
            provider: settings?.provider ?? "anthropic",
            model: settings?.model ?? CLAUDE_MODELS[0].id,
            instructions: settings?.instructions ?? "",
            knowledge: settings?.knowledge ?? "",
            autoReply: settings?.autoReply ?? false,
          }}
        />
      </Card>
      {settings && manage ? (
        <>
          <Card>
            <h2 className="font-semibold">Try it</h2>
            <p className="mt-1 text-sm text-muted">Write a message as a customer would. This only shows the reply; nothing is sent to anyone.</p>
            <AiTester wsId={wsId} />
          </Card>
          <form action={removeAiSettings.bind(null, wsId)}>
            <button className="text-sm text-red-600 hover:underline">Remove AI settings and API key</button>
          </form>
        </>
      ) : null}
      <Card>
        <h2 className="font-semibold">How the AI is used</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            <strong>Auto-reply</strong> answers messages that no keyword or flow handled (before your fallback flow).
          </li>
          <li>
            The <strong>AI reply</strong> step in the flow builder answers at a specific point in a flow.
          </li>
          <li>The AI sees the last 20 messages of the conversation. It stays quiet while a human agent has the chat.</li>
          <li>Usage is billed by your AI provider to your own API key.</li>
        </ul>
      </Card>
    </div>
  );
}
