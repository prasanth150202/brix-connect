# Deploying Brix Connect

This guide takes a fresh server to a running platform with HTTPS, then covers connecting Meta, onboarding resellers, backups and updates. Allow about an hour for the first deployment, plus Meta's app review time.

> **Shortcut:** run `scripts/go-live.sh` from the repository root. It walks through steps 1-6 below (DNS, secrets, SMTP, Meta, start, first white-label), writes `deploy/.env.production` and runs the compose commands. The sections below are the manual version and the reference.

## What you need

- A Linux server (Ubuntu 22.04+ is fine) with **2 vCPU and 4 GB RAM** to start. The load test handled 2,000 WhatsApp messages in about 11 seconds on one app container using roughly 300 MB of memory, so this size has plenty of headroom.
- Docker with the Compose plugin.
- Ports **80** and **443** open to the internet. Nothing else needs to be public.
- A domain for the platform itself, e.g. `app.yourplatform.com`.
- An SMTP provider for login codes (Amazon SES, SendGrid, Postmark, Zoho…). Set up SPF and DKIM for the sending domain so codes don't land in spam.

## 1. DNS

Create an `A` record for your platform host (e.g. `app.yourplatform.com`) pointing at the server's IP address. HTTPS certificates are issued automatically once this resolves.

## 2. Configuration

```bash
git clone <your repository> brix && cd brix/deploy
cp .env.production.example .env.production
```

Fill in `.env.production`. Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

| Setting | What it is |
|---|---|
| `PLATFORM_HOST`, `PUBLIC_BASE_URL` | Your platform host, and the same with `https://` |
| `ACME_EMAIL` | Email for Let's Encrypt certificate notices |
| `POSTGRES_PASSWORD` | Any long random value |
| `AUTH_SECRET`, `ENCRYPTION_KEY` | Two different generated secrets. **Back up `ENCRYPTION_KEY` safely**: without it, saved channel tokens and API keys can't be decrypted. |
| `SMTP_*` | Your email provider's SMTP details |
| `META_APP_SECRET`, `META_VERIFY_TOKEN` | From your Meta app (step 5). Leave empty until then; Telegram and website chat work without them. |
| `META_APP_ID`, `META_LOGIN_CONFIG_ID` | Optional. Turn on the **Connect with Facebook** button on the Channels page (step 5). `META_LOGIN_CONFIG_ID` is only for apps that use Facebook Login for Business. |

The app checks these at startup and refuses to start with a clear message if something is missing or unsafe.

## 3. Start

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml logs -f app
```

Database migrations run automatically on every start. Check health at `https://app.yourplatform.com/api/health`; it should return `"ok":true`.

## 4. Create your own brand (the first white-label)

```bash
docker compose -f docker-compose.prod.yml exec app node scripts/create-whitelabel.mjs \
  --slug brix --name "Brix Connect" --domain app.yourplatform.com --admin-email you@yourcompany.com
```

Open `https://app.yourplatform.com/login` and sign in with that email; the one-time code arrives by email. You're a super admin of this brand: Admin → Settings for branding, Plans and Client Billing for selling.

## 5. Meta app (WhatsApp, Messenger, Instagram)

1. In [Meta for Developers](https://developers.facebook.com/), create a **Business** app and add the WhatsApp, Messenger and Instagram products.
2. Settings → Basic: copy the **App secret** into `META_APP_SECRET`. Pick any random string for `META_VERIFY_TOKEN`. Restart the app.
3. Configure webhooks with callback URL `https://app.yourplatform.com/api/webhooks/meta` and your verify token, and subscribe to these fields:
   - WhatsApp Business Account: `messages`
   - Page: `messages`, `messaging_postbacks`, `messaging_referrals`, `feed`
   - Instagram: `messages`, `comments`
4. Request advanced access for the permissions you use (`whatsapp_business_messaging`, `whatsapp_business_management`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`), then complete Business Verification. Until approved, only people with roles on the app can message your bots.
5. **Connect with Facebook** (optional, no tokens to paste): set `META_APP_ID` (Settings → Basic). In Facebook Login (or Facebook Login for Business) → Settings, add `https://<PUBLIC_BASE_URL host>/api/meta/oauth/callback` under **Valid OAuth Redirect URIs**; for Login for Business also create a Configuration (user access token, the Pages and Instagram permissions) and put its id in `META_LOGIN_CONFIG_ID`. Customers then sign in, choose their Pages, and each Page connects as Messenger plus its linked Instagram account. Until the app passes App Review, only people with a role on the app can complete it.
6. WhatsApp still uses the paste-in form. One-click WhatsApp onboarding is **Embedded Signup**, which needs Meta **Tech Provider** status; apply for it when you are ready.

Telegram needs no platform setup: clients paste a @BotFather token on their Channels page.

## 6. Onboarding resellers

For each reseller, run `create-whitelabel.mjs` with their brand and domain (add `--unverified` to let them prove ownership via DNS themselves). They then:

1. Add a **CNAME** from their domain (e.g. `app.theirbrand.com`) to your `PLATFORM_CNAME_TARGET`.
2. If unverified: add the TXT record shown in Admin → Settings → Domains and click **Verify**.
3. Visit their domain. HTTPS is issued automatically on the first request (only for verified domains).
4. Set up plans and their Razorpay account under Admin → Plans and Client Billing.

## 7. Backups

The `backup` service writes a compressed dump to `deploy/backups/` every 24 hours and keeps 14 days (`BACKUP_KEEP_DAYS`). **Copy these off the server** (e.g. a nightly `rclone` or `aws s3 sync` to object storage) and keep `ENCRYPTION_KEY` with them.

Restore into a running stack:

```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_restore --clean --if-exists -U brix -d brix < backups/brix-YYYYMMDD-HHMMSS.dump
```

Test a restore on a separate machine at least once before relying on it.

## 8. Updating

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Migrations apply on start. Requests in flight during the restart may fail once; Meta and Telegram retry webhooks automatically, and queued work resumes where it stopped.

## 9. Monitoring

- Point an uptime checker at `/api/health`. It returns 503 if the database is unreachable or the background worker has stalled, and reports `queue_backlog` (work waiting more than a minute).
- Server errors are logged as one JSON line each: `docker compose -f docker-compose.prod.yml logs app | grep '"level":"error"'`.

## 10. Scaling

The webhook queue and scheduled jobs are safe to run on several app containers at once (each contact's messages still run in order). To run more, use `--scale app=3` and change both `reverse_proxy app:3000` lines in the Caddyfile to:

```
reverse_proxy {
	dynamic a app 3000
	flush_interval -1
}
```

Move Postgres to a managed database (with point-in-time recovery) when you outgrow one server.
