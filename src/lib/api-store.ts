import "server-only";
import { z } from "zod";
import type { schema } from "@/db";
import { apiAuth, apiError, loadContact } from "@/lib/api";
import { assertFeature, LimitError } from "@/lib/billing/entitlements";
import { CommerceError, type CommerceErrorCode } from "@/lib/commerce";

type Workspace = typeof schema.workspaces.$inferSelect;

const STATUS: Record<CommerceErrorCode, number> = {
  not_found: 404,
  invalid_input: 400,
  invalid_quantity: 400,
  invalid_amount: 400,
  insufficient_stock: 409,
  empty_cart: 409,
  invalid_transition: 409,
};

/**
 * Wrap a store endpoint: authenticate, require the ecommerce plan feature, and turn the store's
 * errors into API errors with a `code` clients can switch on (e.g. `insufficient_stock`).
 */
export async function storeApi(request: Request, run: (workspace: Workspace) => Promise<Response>): Promise<Response> {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  try {
    await assertFeature(auth.workspace, "ecommerce");
    return await run(auth.workspace);
  } catch (e) {
    if (e instanceof CommerceError) return apiError(STATUS[e.code], e.message, { code: e.code });
    if (e instanceof LimitError) return apiError(403, e.message, { code: "not_in_plan" });
    throw e;
  }
}

/** Body of POST /products, and (as a partial) PATCH /products/:id. Money is in minor units. */
export const productBody = z.object({
  name: z.string(),
  description: z.string().nullish(),
  image_url: z.string().nullish(),
  price_minor: z.number(),
  sale_price_minor: z.number().nullish(),
  stock: z.number().nullish(),
  active: z.boolean().default(true),
  category_id: z.number().nullish(),
});

/** A store endpoint about one contact: 404 unless the contact belongs to this bot account. */
export function contactApi(
  request: Request,
  params: Promise<{ id: string }>,
  run: (workspace: Workspace, contact: NonNullable<Awaited<ReturnType<typeof loadContact>>>) => Promise<Response>,
) {
  return storeApi(request, async (ws) => {
    const contact = await loadContact(ws.id, (await params).id);
    return contact ? run(ws, contact) : apiError(404, "Contact not found", { code: "not_found" });
  });
}
