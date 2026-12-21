import "server-only";
import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { secretOf } from "@/lib/crypto";
import {
  createWhatsAppTemplate,
  deleteWhatsAppTemplate,
  editWhatsAppTemplate,
  fetchWhatsAppTemplates,
  templateBody,
} from "@/lib/channels/whatsapp";
import { buildMetaComponents, validateTemplateSpec, type TemplateSpec } from "@/lib/wa-template-spec";

type Channel = typeof schema.channels.$inferSelect;
type TemplateRow = typeof schema.whatsappTemplates.$inferSelect;

/** Templates belong to a WhatsApp business account, not to one phone number. */
export const wabaOf = (channel: Pick<Channel, "config">) => String(channel.config.wabaId ?? "");

/** Meta's webhook says en-US where its API says en_US. */
const normLang = (l: string) => l.trim().replace(/-/g, "_");

/* ------------------------------------------------------------------ */
/* Status webhook                                                      */
/* ------------------------------------------------------------------ */

export type TemplateStatusUpdate = {
  wabaId: string;
  name: string;
  language: string;
  event: string;
  reason: string | null;
  metaId: string | null;
  category: string | null;
  at: Date;
};

const REASONS: Record<string, string> = {
  INVALID_FORMAT: "Meta says the template's format is invalid",
  INCORRECT_CATEGORY: "Meta says the category doesn't fit the content",
  ABUSIVE_CONTENT: "Meta says the content is abusive",
  PROMOTIONAL: "Meta says the content is promotional",
  SCAM: "Meta says the content looks like a scam",
  TAG_CONTENT_MISMATCH: "Meta says the category doesn't match the content",
};

type TemplateStatusValue = {
  event?: string;
  message_template_id?: number | string;
  message_template_name?: string;
  message_template_language?: string;
  message_template_category?: string;
  reason?: string;
  rejection_info?: { reason?: string; recommendation?: string };
  other_info?: { title?: string; description?: string };
  disable_info?: { disable_date?: string };
};

/** `message_template_status_update` changes from a WhatsApp Business Account webhook. */
export function parseTemplateStatusWebhook(body: unknown, now = new Date()): TemplateStatusUpdate[] {
  const out: TemplateStatusUpdate[] = [];
  const b = body as { object?: string; entry?: { id?: string; time?: number; changes?: { field?: string; value?: TemplateStatusValue }[] }[] };
  if (b?.object !== "whatsapp_business_account") return out;
  for (const entry of b.entry ?? []) {
    if (!entry.id) continue;
    const at = typeof entry.time === "number" && entry.time > 0 ? new Date(entry.time * 1000) : now;
    for (const change of entry.changes ?? []) {
      if (change.field !== "message_template_status_update") continue;
      const v = change.value;
      if (!v?.event || !v.message_template_name || !v.message_template_language) continue;
      const parts: string[] = [];
      const code = v.reason && v.reason !== "NONE" ? v.reason : v.rejection_info?.reason && v.rejection_info.reason !== "NONE" ? v.rejection_info.reason : "";
      if (code) parts.push(REASONS[code] ?? code);
      if (v.rejection_info?.recommendation) parts.push(v.rejection_info.recommendation);
      if (v.other_info?.description) parts.push(v.other_info.description);
      out.push({
        wabaId: String(entry.id),
        name: v.message_template_name,
        language: normLang(v.message_template_language),
        event: v.event.toUpperCase(),
        reason: parts.length ? parts.join(". ").slice(0, 500) : null,
        metaId: v.message_template_id != null ? String(v.message_template_id) : null,
        category: v.message_template_category ?? null,
        at,
      });
    }
  }
  return out;
}

/** What a webhook event does to our copy. Only APPROVED templates can be sent. */
export function effectOfEvent(event: string): { kind: "set"; status: string } | { kind: "delete" } | { kind: "keep" } {
  switch (event) {
    case "DELETED":
      return { kind: "delete" };
    case "REINSTATED":
      return { kind: "set", status: "APPROVED" };
    case "FLAGGED": // quality warning; the template can still be sent
      return { kind: "keep" };
    default:
      return { kind: "set", status: event };
  }
}

/** Apply webhook updates to every channel on the same business account. Returns rows changed. */
export async function applyTemplateStatusUpdates(updates: TemplateStatusUpdate[]): Promise<number> {
  let changed = 0;
  for (const u of updates) {
    const effect = effectOfEvent(u.event);
    if (effect.kind === "keep") continue;
    const channelIds = (
      await db
        .select({ id: schema.channels.id })
        .from(schema.channels)
        .where(and(eq(schema.channels.type, "whatsapp"), sql`${schema.channels.config}->>'wabaId' = ${u.wabaId}`))
    ).map((c) => c.id);
    if (!channelIds.length) continue;

    const t = schema.whatsappTemplates;
    // Ignore an event older than what we already know (webhooks are retried and can arrive late).
    const target = and(
      inArray(t.channelId, channelIds),
      eq(t.name, u.name),
      sql`replace(${t.language}, '-', '_') = ${u.language}`,
      or(isNull(t.statusAt), lte(t.statusAt, u.at)),
    );
    if (effect.kind === "delete") {
      changed += (await db.delete(t).where(target).returning({ id: t.id })).length;
    } else {
      changed += (
        await db
          .update(t)
          .set({
            status: effect.status,
            reason: effect.status === "APPROVED" || effect.status === "PENDING" ? null : u.reason,
            statusAt: u.at,
            ...(u.metaId ? { metaId: u.metaId } : {}),
            ...(u.category ? { category: u.category } : {}),
          })
          .where(target)
          .returning({ id: t.id })
      ).length;
    }
  }
  return changed;
}

/* ------------------------------------------------------------------ */
/* Sync, create, edit, delete                                          */
/* ------------------------------------------------------------------ */

export type TemplateResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Pull every template from Meta; add or refresh ours and drop ones deleted at Meta. */
export async function syncChannelTemplates(channel: Channel): Promise<TemplateResult<{ count: number; removed: number }>> {
  const waba = wabaOf(channel);
  if (!waba) return { ok: false, error: "This channel has no WhatsApp business account id." };
  const r = await fetchWhatsAppTemplates(waba, secretOf(channel, "accessToken"));
  if (!r.ok) return { ok: false, error: `Meta: ${r.error}` };

  const t = schema.whatsappTemplates;
  const now = new Date();
  for (const m of r.data) {
    const { body, paramCount } = templateBody(m.components);
    const language = normLang(m.language);
    const values = {
      status: m.status,
      category: m.category ?? null,
      body,
      paramCount,
      components: m.components ?? [],
      metaId: m.id ?? null,
      statusAt: now,
      syncedAt: now,
    };
    await db
      .insert(t)
      .values({ channelId: channel.id, name: m.name, language, ...values })
      .onConflictDoUpdate({
        target: [t.channelId, t.name, t.language],
        // Keep the rejection reason only while the status hasn't changed.
        set: { ...values, reason: sql`case when ${t.status} = excluded.status then ${t.reason} else null end` },
      });
  }

  // Drop ours that Meta no longer has. Safe: fetchWhatsAppTemplates fails rather than return a partial list.
  const keep = new Set(r.data.map((m) => `${m.name}\u0000${normLang(m.language)}`));
  const existing = await db.select({ id: t.id, name: t.name, language: t.language }).from(t).where(eq(t.channelId, channel.id));
  const stale = existing.filter((e) => !keep.has(`${e.name}\u0000${normLang(e.language)}`)).map((e) => e.id);
  if (stale.length) await db.delete(t).where(inArray(t.id, stale));
  return { ok: true, count: r.data.length, removed: stale.length };
}

function rowValues(spec: TemplateSpec) {
  const components = buildMetaComponents(spec);
  const { body, paramCount } = templateBody(components as { type: string; text?: string }[]);
  return { components, body, paramCount };
}

/** Validate, submit to Meta for review, and remember it. */
export async function submitTemplate(channel: Channel, spec: TemplateSpec): Promise<TemplateResult<{ status: string }>> {
  const errors = validateTemplateSpec(spec);
  if (errors.length) return { ok: false, error: errors[0] };
  const waba = wabaOf(channel);
  if (!waba) return { ok: false, error: "This channel has no WhatsApp business account id." };
  const name = spec.name.trim();
  const language = spec.language.trim();
  const { components, body, paramCount } = rowValues(spec);

  const r = await createWhatsAppTemplate(waba, secretOf(channel, "accessToken"), { name, language, category: spec.category, components });
  if (!r.ok) return { ok: false, error: `Meta: ${r.error}` };

  const status = r.data.status ?? "PENDING";
  const now = new Date();
  const values = { status, category: r.data.category ?? spec.category, body, paramCount, components, metaId: r.data.id ?? null, reason: null, statusAt: now, syncedAt: now };
  await db
    .insert(schema.whatsappTemplates)
    .values({ channelId: channel.id, name, language, ...values })
    .onConflictDoUpdate({ target: [schema.whatsappTemplates.channelId, schema.whatsappTemplates.name, schema.whatsappTemplates.language], set: values });
  return { ok: true, status };
}

/** Edit an existing template. Meta re-reviews it, so it can't be sent until approved again. */
export async function editTemplate(channel: Channel, row: TemplateRow, spec: TemplateSpec): Promise<TemplateResult<{ status: string }>> {
  const errors = validateTemplateSpec({ ...spec, name: row.name, language: row.language, category: spec.category });
  if (errors.length) return { ok: false, error: errors[0] };
  if (!row.metaId) return { ok: false, error: "Sync templates first so Meta's id for this one is known." };
  const { components, body, paramCount } = rowValues(spec);
  const r = await editWhatsAppTemplate(row.metaId, secretOf(channel, "accessToken"), components);
  if (!r.ok) return { ok: false, error: `Meta: ${r.error}` };
  await db
    .update(schema.whatsappTemplates)
    .set({ components, body, paramCount, status: "PENDING", reason: null, statusAt: new Date() })
    .where(eq(schema.whatsappTemplates.id, row.id));
  return { ok: true, status: "PENDING" };
}

/** Delete one language of a template at Meta, then forget it on every channel of that account. */
export async function deleteTemplate(channel: Channel, row: TemplateRow): Promise<TemplateResult> {
  const waba = wabaOf(channel);
  if (!row.metaId) return { ok: false, error: "Sync templates first so Meta's id for this one is known." };
  const r = await deleteWhatsAppTemplate(waba, secretOf(channel, "accessToken"), row.name, row.metaId);
  if (!r.ok) return { ok: false, error: `Meta: ${r.error}` };
  const siblings = (
    await db
      .select({ id: schema.channels.id })
      .from(schema.channels)
      .where(and(eq(schema.channels.type, "whatsapp"), sql`${schema.channels.config}->>'wabaId' = ${waba}`))
  ).map((c) => c.id);
  await db
    .delete(schema.whatsappTemplates)
    .where(and(inArray(schema.whatsappTemplates.channelId, siblings.length ? siblings : [channel.id]), eq(schema.whatsappTemplates.name, row.name), eq(schema.whatsappTemplates.language, row.language)));
  return { ok: true };
}
