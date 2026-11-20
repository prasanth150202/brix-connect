import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/ui";

/** Sections not built yet. Each one moves to its own folder when implemented. */
const planned: Record<string, { title: string; milestone: string; items: string[] }> = {
};

export default async function PlannedSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const p = planned[section];
  if (!p) notFound();
  return <ComingSoon title={p.title} items={p.items} milestone={p.milestone} />;
}
