import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveWebchat } from "@/lib/webchat";
import { Chat } from "./chat";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };

/** The chat window. Loaded inside the embed script's iframe, or opened directly as a preview. */
export default async function WebchatPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!(await resolveWebchat(key))) notFound();
  return <Chat chatKey={key} />;
}
