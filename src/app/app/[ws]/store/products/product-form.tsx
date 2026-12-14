"use client";

import { useActionState } from "react";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui";
import { deleteProductAction, saveProductAction } from "../actions";

export type ProductFormValues = {
  name: string;
  shortDescription: string;
  imageUrl: string;
  price: string;
  salePrice: string;
  stock: string;
  active: boolean;
  categoryId: string;
};

export function ProductForm({
  wsId,
  productId,
  initial,
  categories,
  currency,
}: {
  wsId: string;
  productId: number | null;
  initial: ProductFormValues;
  categories: { id: number; name: string }[];
  currency: string;
}) {
  const [state, action, pending] = useActionState(saveProductAction.bind(null, wsId, productId), undefined);
  return (
    <div className="max-w-2xl space-y-6">
      <form action={action} className="card-shadow space-y-4 rounded-2xl border border-border bg-surface p-6">
        <Field label="Name">
          <Input name="name" defaultValue={initial.name} required maxLength={120} />
        </Field>
        <Field label="Short description" hint="Shown under the product in chat. Up to 300 characters.">
          <Input name="shortDescription" defaultValue={initial.shortDescription} maxLength={300} />
        </Field>
        <Field label="Image link" hint="A public https:// link to a photo. Optional.">
          <Input name="imageUrl" defaultValue={initial.imageUrl} placeholder="https://" inputMode="url" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={`Price (${currency})`}>
            <Input name="price" defaultValue={initial.price} inputMode="decimal" placeholder="249.00" required />
          </Field>
          <Field label="Sale price" hint="Lower than the price. Optional.">
            <Input name="salePrice" defaultValue={initial.salePrice} inputMode="decimal" placeholder="199.00" />
          </Field>
          <Field label="Stock" hint="Leave empty to not track stock.">
            <Input name="stock" defaultValue={initial.stock} inputMode="numeric" placeholder="∞" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">
            <Select name="categoryId" defaultValue={initial.categoryId}>
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Or create a category">
            <Input name="newCategory" maxLength={60} placeholder="e.g. Tea" />
          </Field>
        </div>
        <Checkbox name="active" defaultChecked={initial.active} label="On sale" hint="Switch off to hide this product from customers." />
        {state?.error ? (
          <p role="alert" className="text-sm text-red-700">
            {state.error}
          </p>
        ) : null}
        <Button disabled={pending}>{pending ? "Saving…" : productId ? "Save changes" : "Add product"}</Button>
      </form>

      {productId ? (
        <form
          action={deleteProductAction.bind(null, wsId, productId)}
          onSubmit={(e) => {
            if (!confirm("Delete this product? It disappears from the store and open carts. Past orders keep their details.")) e.preventDefault();
          }}
        >
          <Button variant="danger">Delete product</Button>
        </form>
      ) : null}
    </div>
  );
}
