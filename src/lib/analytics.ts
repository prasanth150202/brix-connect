import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export type DailyMessages = { day: string; received: number; bot: number; agent: number };

/** Headline numbers and chart series for one workspace, bucketed in its timezone. */
export async function workspaceAnalytics(workspaceId: number, timezone: string) {
  const [kpi] = await db.execute<{
    contacts: number;
    new_contacts: number;
    open_conversations: number;
    needs_human: number;
    received_7d: number;
    sent_7d: number;
  }>(sql`
    select
      (select count(*)::int from contacts where workspace_id = ${workspaceId}) as contacts,
      (select count(*)::int from contacts where workspace_id = ${workspaceId} and created_at > now() - interval '7 days') as new_contacts,
      (select count(*)::int from conversations where workspace_id = ${workspaceId} and status = 'open' and last_message_at is not null) as open_conversations,
      (select count(*)::int from conversations where workspace_id = ${workspaceId} and status = 'open' and mode = 'human') as needs_human,
      (select count(*)::int from messages where workspace_id = ${workspaceId} and direction = 'in' and created_at > now() - interval '7 days') as received_7d,
      (select count(*)::int from messages where workspace_id = ${workspaceId} and direction = 'out' and sender_type <> 'system' and created_at > now() - interval '7 days') as sent_7d`);

  const daily = await db.execute<DailyMessages>(sql`
    with days as (
      select generate_series((now() at time zone ${timezone})::date - 13, (now() at time zone ${timezone})::date, interval '1 day')::date as d
    )
    select to_char(days.d, 'YYYY-MM-DD') as day,
      count(m.id) filter (where m.direction = 'in')::int as received,
      count(m.id) filter (where m.sender_type = 'bot')::int as bot,
      count(m.id) filter (where m.sender_type = 'agent')::int as agent
    from days
    left join messages m
      on m.workspace_id = ${workspaceId}
      and m.created_at >= (days.d::timestamp at time zone ${timezone})
      and m.created_at < ((days.d + 1)::timestamp at time zone ${timezone})
    group by days.d
    order by days.d`);

  const byChannel = await db.execute<{ channel: string; contacts: number }>(sql`
    select channel_type::text as channel, count(*)::int as contacts
    from contacts where workspace_id = ${workspaceId}
    group by channel_type order by contacts desc`);

  return { kpi, daily: [...daily], byChannel: [...byChannel] };
}
