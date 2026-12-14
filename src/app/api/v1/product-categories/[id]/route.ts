import { NextResponse } from "next/server";
import { apiError, parseId } from "@/lib/api";
import { storeApi } from "@/lib/api-store";
import { deleteCategory } from "@/lib/catalog";

/** DELETE /api/v1/product-categories/:id — products in it just lose the category. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return storeApi(request, async (ws) => {
    const id = parseId((await params).id);
    if (id === null) return apiError(404, "Category not found", { code: "not_found" });
    await deleteCategory(ws.id, id);
    return new NextResponse(null, { status: 204 });
  });
}
