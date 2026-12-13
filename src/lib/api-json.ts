import type { schema } from "@/db";

/** Public JSON shapes for the REST API, kept apart from the database rows. */
export const tagJson = (t: typeof schema.tags.$inferSelect) => ({ id: t.id, name: t.name, created_at: t.createdAt });

export const customFieldJson = (f: typeof schema.customFields.$inferSelect) => ({
  id: f.id,
  name: f.name,
  type: f.type,
  description: f.description,
  created_at: f.createdAt,
});
