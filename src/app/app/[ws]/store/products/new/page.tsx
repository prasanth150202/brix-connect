import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireManager } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace } = await requireManager(ws, "add products");
  const categories = await db.select().from(schema.productCategories).where(eq(schema.productCategories.workspaceId, workspace.id)).orderBy(asc(schema.productCategories.name));
  return (
    <div className="space-y-6">
      <Link href={`/app/${workspace.id}/store/products`} className="text-sm text-muted hover:text-foreground">
        ← Products
      </Link>
      <PageHeader title="Add product" />
      <ProductForm
        wsId={String(workspace.id)}
        productId={null}
        currency={workspace.currency}
        categories={categories}
        initial={{ name: "", shortDescription: "", imageUrl: "", price: "", salePrice: "", stock: "", active: true, categoryId: "" }}
      />
    </div>
  );
}
