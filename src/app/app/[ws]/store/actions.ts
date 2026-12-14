"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager, requireMember } from "@/lib/auth";
import { assertFeature } from "@/lib/billing/entitlements";
import { cancelOrder, CommerceError, markPaid, setDiscount, setStatus } from "@/lib/commerce";
import { deleteCategory, deleteProduct, saveCategory, saveProduct, saveStoreSettings } from "@/lib/catalog";
import { parseMinor } from "@/lib/money";
import type { schema } from "@/db";

type FormState = { error?: string; saved?: boolean } | undefined;

const manager = (wsId: string) => requireManager(wsId, "change the store");
const message = (e: unknown) => {
  if (e instanceof CommerceError) return e.message;
  throw e;
};
const blank = (v: FormDataEntryValue | null) => String(v ?? "").trim();

/** Prices are typed as 249.50; empty means "none". Returns undefined for something that isn't an amount. */
function amount(v: FormDataEntryValue | null): number | null | undefined {
  const s = blank(v);
  return s === "" ? null : (parseMinor(s) ?? undefined);
}

export async function saveProductAction(wsId: string, productId: number | null, _: FormState, form: FormData): Promise<FormState> {
  const { workspace } = await manager(wsId);
  await assertFeature(workspace, "ecommerce");
  const price = amount(form.get("price"));
  const sale = amount(form.get("salePrice"));
  if (price === undefined || price === null) return { error: "Enter the price, like 249 or 249.50." };
  if (sale === undefined) return { error: "Enter the sale price like 199 or 199.50, or leave it empty." };
  const stockText = blank(form.get("stock"));
  const stock = stockText === "" ? null : Number(stockText);
  try {
    const newCategory = blank(form.get("newCategory"));
    const picked = blank(form.get("categoryId"));
    const categoryId = newCategory ? (await saveCategory(workspace.id, newCategory)).id : picked ? Number(picked) : null;
    await saveProduct(workspace.id, productId, {
      name: blank(form.get("name")),
      shortDescription: blank(form.get("shortDescription")),
      imageUrl: blank(form.get("imageUrl")),
      priceMinor: price,
      salePriceMinor: sale,
      stock,
      active: form.get("active") === "on",
      categoryId,
    });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/app/${workspace.id}/store`, "layout");
  redirect(`/app/${workspace.id}/store/products`);
}

export async function deleteProductAction(wsId: string, productId: number) {
  const { workspace } = await manager(wsId);
  try {
    await deleteProduct(workspace.id, productId);
  } catch (e) {
    message(e);
  }
  revalidatePath(`/app/${workspace.id}/store`, "layout");
  redirect(`/app/${workspace.id}/store/products`);
}

export async function deleteCategoryAction(wsId: string, categoryId: number) {
  const { workspace } = await manager(wsId);
  try {
    await deleteCategory(workspace.id, categoryId);
  } catch (e) {
    message(e);
  }
  revalidatePath(`/app/${workspace.id}/store`, "layout");
}

export async function saveSettingsAction(wsId: string, _: FormState, form: FormData): Promise<FormState> {
  const { workspace } = await manager(wsId);
  const shipping = amount(form.get("shipping"));
  if (shipping === undefined || shipping === null) return { error: "Enter the shipping cost, like 49 or 49.50 (0 for free shipping)." };
  try {
    await saveStoreSettings(workspace.id, { currency: blank(form.get("currency")), shippingFlatMinor: shipping });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/app/${workspace.id}/store`, "layout");
  return { saved: true };
}

export type OrderOp =
  | { op: "paid" }
  | { op: "status"; status: (typeof schema.orderStatus.enumValues)[number] }
  | { op: "cancel" }
  | { op: "discount"; amount: string };

/** Team members (not read-only viewers) run orders day to day. */
export async function orderAction(wsId: string, orderId: number, input: OrderOp): Promise<{ error?: string }> {
  const { workspace } = await requireMember(wsId);
  try {
    if (input.op === "paid") await markPaid(workspace.id, orderId);
    else if (input.op === "status") await setStatus(workspace.id, orderId, input.status);
    else if (input.op === "cancel") await cancelOrder(workspace.id, orderId);
    else {
      const minor = parseMinor(input.amount.trim() || "0");
      if (minor === null) return { error: "Enter the discount like 50 or 50.50." };
      await setDiscount(workspace.id, orderId, minor);
    }
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/app/${workspace.id}/store`, "layout");
  return {};
}
