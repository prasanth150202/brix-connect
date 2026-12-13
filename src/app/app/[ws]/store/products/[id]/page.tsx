import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseId } from "@/lib/api";
import { requireManager } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Edit product" };

const major = (minor: number | null) => (minor === null ? "" : (minor / 100).toFixed(2));

export default async function EditProductPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  const { workspace } = await requireManager(ws, "edit products");
  const productId = parseId(id);
  if (!productId) notFound();
  const [[p], categories] = await Promise.all([
    db
      .select()
      .from(schema.products)
      .where(and(eq(schema.products.id, productId), eq(schema.products.workspaceId, workspace.id), isNull(schema.products.deletedAt))),
    db.select().from(schema.productCategories).where(eq(schema.productCategories.workspaceId, workspace.id)).orderBy(asc(schema.productCategories.name)),
  ]);
  if (!p) notFound();
  return (
    <div className="space-y-6">
      <Link href={`/app/${workspace.id}/store/products`} className="text-sm text-muted hover:text-foreground">
        ← Products
      </Link>
      <PageHeader title={p.name} />
      <ProductForm
        wsId={String(workspace.id)}
        productId={p.id}
        currency={workspace.currency}
        categories={categories}
        initial={{
          name: p.name,
          shortDescription: p.shortDescription ?? "",
          imageUrl: p.imageUrl ?? "",
          price: major(p.priceMinor),
          salePrice: major(p.salePriceMinor),
          stock: p.stock === null ? "" : String(p.stock),
          active: p.active,
          categoryId: p.categoryId === null ? "" : String(p.categoryId),
        }}
      />
    </div>
  );
}
