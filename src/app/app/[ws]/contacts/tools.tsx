"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { Button, Input, Select } from "@/components/ui";
import { addContactTag, importContactsAction, removeContactTag } from "./actions";

export function TagCell({ wsId, contactId, tags, suggestions, readOnly }: { wsId: string; contactId: number; tags: string[]; suggestions: string; readOnly: boolean }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.error);
      if (!r.error) setAdding(false);
    });
  return (
    <div className="flex min-w-40 flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-gray-700 ring-1 ring-inset ring-gray-200">
          {t}
          {readOnly ? null : (
            <button
              type="button"
              aria-label={`Remove tag ${t}`}
              disabled={pending}
              onClick={() => run(() => removeContactTag(wsId, contactId, t))}
              className="grid size-4 place-items-center rounded-full text-gray-500 hover:bg-gray-200 hover:text-foreground"
            >
              ×
            </button>
          )}
        </span>
      ))}
      {readOnly ? null : adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem("tag") as HTMLInputElement;
            if (input.value.trim()) run(() => addContactTag(wsId, contactId, input.value));
            else setAdding(false);
          }}
        >
          <input
            name="tag"
            autoFocus
            list={`tags-${suggestions}`}
            maxLength={100}
            placeholder="Tag name"
            aria-label="New tag"
            onBlur={(e) => !e.currentTarget.value && setAdding(false)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
            className="w-28 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs outline-none focus:border-brand"
          />
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="rounded-full border border-dashed border-border px-2 py-0.5 text-xs text-muted hover:border-brand hover:text-foreground">
          + Tag
        </button>
      )}
      {error ? <span className="w-full text-xs text-red-600">{error}</span> : null}
    </div>
  );
}

export function ImportPanel({ wsId, channels }: { wsId: string; channels: string[] }) {
  const [state, action, pending] = useActionState(importContactsAction.bind(null, wsId), undefined);
  const [channel, setChannel] = useState(channels[0] ?? "whatsapp");
  return (
    <details className="card-shadow group mb-6 rounded-2xl border border-border bg-surface open:p-5 [&:not([open])]:p-0">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-2xl px-5 py-3.5 text-sm font-medium group-open:mb-4 group-open:p-0 [&::-webkit-details-marker]:hidden">
        <span>Import contacts from a CSV file</span>
        <span aria-hidden="true" className="text-muted transition group-open:rotate-180">⌄</span>
      </summary>
      {channels.length === 0 ? (
        <p className="text-sm text-muted">Connect a channel first. Imported contacts need a channel to be messaged on.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => action(data));
          }}
          className="space-y-4"
        >
          <p className="text-sm text-muted">
            One contact per row. Columns: <code>name</code>, <code>phone</code> (international format, e.g. +919876543210), <code>email</code>, <code>tags</code> (separate several with ;). Any other column is saved as a custom field.
            {channel !== "whatsapp" ? <> For {channel}, add an <code>id</code> column instead of <code>phone</code>.</> : null} Existing contacts are updated, not duplicated. Up to 2,000 rows.
          </p>
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Channel</span>
              <Select name="channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
                {channels.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Tag everyone as (optional)</span>
              <Input name="tags" placeholder="e.g. imported, spring-sale" maxLength={300} />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">CSV file</span>
            <input type="file" name="file" accept=".csv,text/csv,.txt" className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-gray-100 file:px-4 file:py-2 file:text-sm file:font-medium file:text-foreground hover:file:bg-gray-200" />
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted hover:text-foreground">Or paste the CSV text</summary>
            <textarea name="text" rows={5} placeholder={"name,phone,email,tags\nAsha,+919876543210,asha@example.com,vip;lead"} className="mt-2 w-full rounded-xl border border-border bg-field px-3.5 py-2.5 font-mono text-xs outline-none focus:border-brand" />
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={pending}>{pending ? "Importing…" : "Import"}</Button>
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent("name,phone,email,tags,city\nAsha Rao,+919876543210,asha@example.com,vip;lead,Pune\n")}`} download="contacts-example.csv" className="text-sm text-link hover:underline">
              Download an example
            </a>
          </div>
          {state && !pending ? (
            "error" in state ? (
              <p role="alert" className="text-sm text-red-600">{state.error}</p>
            ) : (
              <div role="status" className="space-y-1 rounded-xl bg-gray-50 px-4 py-3 text-sm">
                <p className="font-medium">
                  {state.created} added, {state.updated} updated{state.skipped ? `, ${state.skipped} skipped` : ""}.
                </p>
                {state.errors.length ? (
                  <ul className="list-disc pl-5 text-muted">
                    {state.errors.map((e, i) => (
                      <li key={i}>
                        Line {e.line}: {e.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )
          ) : null}
        </form>
      )}
    </details>
  );
}
