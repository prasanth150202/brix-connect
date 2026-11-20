"use client";

import { startTransition, useActionState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { createCommentAutomation } from "./actions";

export function CommentForm({ wsId, channels }: { wsId: string; channels: { id: number; name: string; type: string }[] }) {
  const [state, action, pending] = useActionState(createCommentAutomation.bind(null, wsId), undefined);
  const area = "w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-brand";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        startTransition(() => {
          action(data);
          form.reset();
        });
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input name="name" required maxLength={80} placeholder="e.g. Price enquiries on the launch post" />
        </Field>
        <Field label="Account">
          <Select name="channelId">
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type === "instagram" ? "Instagram" : "Facebook"})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Only this post (optional)" hint="Post or media ID. Leave empty for all posts.">
          <Input name="postId" maxLength={100} />
        </Field>
        <Field label="Only comments containing (optional)" hint="Comma-separated, e.g. price, how much, details">
          <Input name="keywords" maxLength={1000} />
        </Field>
      </div>
      <Field label="Public replies" hint="One per line; one is picked at random. Use {{name}} for the commenter's first name. Leave empty to only send a private message.">
        <textarea name="publicReplies" rows={3} className={area} placeholder={"Thanks {{name}}! Check your DMs 📩\nSent you the details, {{name}}!"} />
      </Field>
      <Field label="Private message" hint="Sent once to the commenter's inbox. When they reply, the conversation continues with your bot.">
        <textarea name="privateReply" rows={3} maxLength={1000} className={area} placeholder="Hi {{name}}! Here are the details you asked for…" />
      </Field>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Create automation"}</Button>
        {state?.saved && !pending ? <span className="text-sm text-green-700">Created</span> : null}
        {state?.error && !pending ? <span className="text-sm text-red-600">{state.error}</span> : null}
      </div>
    </form>
  );
}
