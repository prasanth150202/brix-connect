# Brix Connect

A multi-tenant, white-label chatbot platform. Resellers run the platform under their own brand and domain, and their clients build bots for WhatsApp, Instagram, Messenger, webchat and more.

There are two apps in one codebase:

- **Client app** (`/app`): bot accounts, inbox, contacts, flows, broadcasts, tools, settings.
- **Reseller admin panel** (`/admin`): analytics, bot accounts, users, branding and domains, admins, billing.

The white-label is chosen from the request's host name (`domains` table), so one deployment serves many brands.

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind CSS 4 · PostgreSQL 17 · Drizzle ORM · zod

## Getting started

Requires Node 22+ and Docker.

```bash
npm install
cp .env.example .env.local      # then set AUTH_SECRET (command is in the file)
npm run db:up                   # Postgres on 127.0.0.1:5433
npm run db:migrate
npm run db:seed                 # two demo white-labels + an admin user
npm run dev
```

Open http://localhost:3000 and log in as `admin@brix.local` (or set `SEED_ADMIN_EMAIL` before seeding). Without SMTP configured, the 6-digit login code is printed in the `npm run dev` terminal.

Multi-tenancy locally: http://demo.localhost:3000 is a second white-label ("Demo Reseller") with its own branding and users.

## Deploying

See **[DEPLOY.md](DEPLOY.md)** for the production setup (Docker Compose with Postgres, Caddy for HTTPS, backups).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run typecheck` / `npm run lint` | Type check / lint |
| `npm run db:generate` | Create a migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Seed local data (safe to re-run) |
| `npm run db:studio` | Browse the database |

## Layout

```
src/db/schema.ts        all tables
src/lib/tenant.ts       host -> white-label resolution
src/lib/auth.ts         login codes, sessions, permission checks
src/app/login           email one-time-code login
src/app/app             client app (bot accounts and their sections)
src/app/admin           reseller admin panel
src/lib/flows/types.ts  flow graph format (shared by editor, actions, engine)
src/lib/engine          runs flows when messages arrive
src/lib/realtime.ts     Postgres LISTEN/NOTIFY -> Server-Sent Events
src/lib/channels        WhatsApp / Meta / Telegram adapters (verify, parse webhooks, send)
src/lib/queue.ts, worker.ts   webhook queue and its background worker
src/lib/jobs.ts, job-handlers.ts   scheduled jobs (Wait steps, broadcasts, sequence steps)
src/lib/ai               AI replies (Claude via the Anthropic SDK; OpenAI and Gemini over HTTP)
src/app/webchat, public/webchat.js   website chat widget
```

## Website chat

Each bot account gets a webchat channel. Settings shows the embed snippet:

```html
<script src="https://YOUR-DOMAIN/webchat.js" data-key="wc_..." async></script>
```

"Open preview" in Settings opens the chat directly for testing.

## Messaging channels

Clients connect channels from **Channels** in each bot account. Credentials are checked with the provider, then stored encrypted (`ENCRYPTION_KEY`).

**Meta (WhatsApp, Messenger, Instagram)** use the platform's Meta app:

1. Set `META_APP_SECRET` (App settings > Basic) and `META_VERIFY_TOKEN` (any random string).
2. In the Meta app, add the webhook callback `https://YOUR-DOMAIN/api/webhooks/meta` with that verify token, for:
   WhatsApp Business Account (`messages`), Page (`messages`, `messaging_postbacks`) and Instagram (`messages`).
3. Clients then connect with a Phone number ID + WABA ID + permanent token (WhatsApp), or a Page ID + Page token (Messenger/Instagram).

**Telegram** needs only a bot token from @BotFather. The app registers the webhook itself at `PUBLIC_BASE_URL`, which must be public https (use a tunnel such as `cloudflared tunnel --url http://localhost:3000` in development).

## API & webhooks

Each bot account has an API key (Settings → Developers). REST endpoints live under `/api/v1` (contacts, messages, flows); see the Developers page for the reference. Webhooks are signed with `X-Brix-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">` using the endpoint's secret.

## Client billing

Resellers sell plans to their clients from **Admin → Plans** and **Admin → Client Billing**:

1. Create plans (price, trial, limits, features). With no plans, every account is unlimited.
2. Enter your Razorpay Key ID, Key secret and a webhook secret (verified against Razorpay on save).
3. In Razorpay, add the webhook URL shown on that page with the same secret and all `subscription.*` events.

Clients subscribe from **Billing** in their account (redirect to Razorpay's hosted payment page). If a payment lapses, the bot pauses after a 7-day grace period; the inbox keeps working. Admins can assign plans manually (offline payment, comps, trial extensions) from Bot Accounts → Manage.

Webhooks are acknowledged immediately and queued in `inbound_events`; a worker started from `src/instrumentation.ts` processes them, one at a time per contact. Set `DISABLE_WORKER=1` to run a web-only instance.

## Roadmap

- [x] **M1: Foundation.** Multi-tenant data model, domain-based branding, email code login, sessions with "log in as user", reseller admin panel (analytics, bot accounts, users, branding/domains, admins), client app shell and settings.
- [x] **M2: Bot core.** Visual flow builder (draft/publish, keyword triggers), flow engine (messages, buttons, questions with validation, conditions, actions, handover), welcome/fallback flows, embeddable webchat widget, real-time inbox (take over / hand back, assign, archive, send flow, tags and fields).
- [x] **M3: Channels.** WhatsApp Cloud API, Messenger, Instagram and Telegram (connect, receive, send with buttons, delivery receipts), webhook queue with per-contact ordering, encrypted channel credentials, development mode (testers only).
- [ ] **M3b: WhatsApp extras.** Embedded Signup (one-click connect, needs Meta Tech Provider), message templates, 24-hour window handling, media download.
- [x] **M4: Growth.** Scheduled jobs; Wait and AI-reply flow steps; AI Center (Claude / OpenAI / Gemini with the client's own key, auto-reply, test box); broadcasts (text, flow or WhatsApp template; tag audiences; scheduling; delivery/read report); WhatsApp template sync; drip sequences; account analytics dashboard.
- [x] **M5: Business.** Plans with limits and feature switches, client billing through the reseller's own Razorpay account (subscriptions, webhooks, grace period, cancel), manual plan assignment, team members and roles, triggers & actions (with loop protection), pipelines (kanban), template store with admin approval.
- [x] **M6: Engagement & integrations.** Entry-point links and QR codes (all channels, click/conversion tracking), outgoing webhooks (signed, retried, private-network protected), public REST API, appointment booking (calendars, personal booking links, reminders), Facebook/Instagram comment automations and Instagram story triggers.
- [x] **Production readiness.** Docker image (standalone build, migrations on start), Caddy with automatic HTTPS incl. on-demand certificates for verified reseller domains, DNS verification of custom domains, security headers, shared per-IP rate limits, startup config checks, health endpoint, structured error logs, hourly cleanup, daily backups, reseller onboarding script, load-tested. See [DEPLOY.md](DEPLOY.md).
- [ ] **Next.** WhatsApp Embedded Signup, data import from Zingbot/Chatrace exports, questionnaires, e-commerce.
