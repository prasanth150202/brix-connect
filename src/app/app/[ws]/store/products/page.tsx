import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManage, requireWorkspace } from "@/lib/auth";
import { formatMinor } from "@/lib/money";
import { Badge, Button, ButtonLink, Card, PageHeader, Table, Td } from "@/components/ui";
import { deleteCategoryAction } from "../actions";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, role } = await requireWorkspace(ws);
  const wsId = String(workspace.id);
  const base = `/app/${wsId}/store`;
  const manage = canManage(role);
  const [products, categories] = await Promise.all([
    db
      .select({ p: schema.products, category: schema.productCategories.name })
      .from(schema.products)
      .leftJoin(schema.productCategories, eq(schema.productCategories.id, schema.products.categoryId))
      .where(and(eq(schema.products.workspaceId, workspace.id), isNull(schema.products.deletedAt)))
      .orderBy(asc(schema.products.name)),
    db.select().from(schema.productCategories).where(eq(schema.productCategories.workspaceId, workspace.id)).orderBy(asc(schema.productCategories.name)),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description="What customers can buy in chat. Switch a product off to hide it without deleting it."
        actions={manage ? <ButtonLink href={`${base}/products/new`}>Add product</ButtonLink> : null}
      />
      <Table head={["Product", "Category", "Price", "Stock", "Status"]} empty={products.length ? undefined : "No products yet."}>
        {products.map(({ p, category }) => (
          <tr key={p.id}>
            <Td className="font-medium">
              {manage ? (
                <Link href={`${base}/products/${p.id}`} className="hover:text-brand hover:underline">
                  {p.name}
                </Link>
              ) : (
                p.name
              )}
            </Td>
            <Td className="text-muted">{category ?? "—"}</Td>
            <Td className="tabular-nums">
              {p.salePriceMinor !== null && p.salePriceMinor < p.priceMinor ? (
                <>
                  {formatMinor(p.salePriceMinor, workspace.currency)} <s className="text-muted">{formatMinor(p.priceMinor, workspace.currency)}</s>
                </>
              ) : (
                formatMinor(p.priceMinor, workspace.currency)
              )}
            </Td>
            <Td>{p.stock === null ? <span className="text-muted">Not tracked</span> : p.stock === 0 ? <Badge tone="red">Out of stock</Badge> : p.stock}</Td>
            <Td>{p.active ? <Badge tone="green">On sale</Badge> : <Badge>Hidden</Badge>}</Td>
          </tr>
        ))}
      </Table>

      {categories.length ? (
        <Card>
          <h2 className="mb-3 font-semibold">Categories</h2>
          <ul className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border border-border py-1 pl-3 pr-1 text-sm">
                {c.name}
                {manage ? (
                  <form action={deleteCategoryAction.bind(null, wsId, c.id)}>
                    <Button variant="ghost" className="!px-2 !py-0.5 text-xs text-muted" aria-label={`Delete category ${c.name}`}>
                      ✕
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Deleting a category keeps its products; they just lose the category. Add one while editing a product.</p>
        </Card>
      ) : null}
    </div>
  );
}
