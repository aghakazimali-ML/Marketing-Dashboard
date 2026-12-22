# NETS International: Marketing Analytics Dashboard

A private, white-label analytics dashboard for **NETS International**: LinkedIn, Facebook, Instagram, YouTube and Google Analytics 4 in one place, with reports (CSV / Excel / PDF), AI insights, team access, scheduled email reports and read-only API keys. Every feature is included for everyone who signs in: there are no plans, prices or payments.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · Recharts · **PostgreSQL** (Prisma 7 + `pg`) · Zod · Resend.
**Deployment model:** a single installation with its own PostgreSQL database, run by NETS International.
**Branding:** the product name is `NETS International` (`src/lib/brand.ts`) and the logo is `public/nets-logo-animated.webp` on screen, with `public/nets-logo.png` as the still version for PDF reports and reduced motion (it has a white wordmark, so it is shown on dark-green tiles). The browser icon is `src/app/icon.png`.

## Privacy page

`/privacy` is a public page, linked from the sign-in screens. It fills in the organisation details from `COMPANY_NAME` (default `NETS International`), `COMPANY_ADDRESS`, `COMPANY_COUNTRY`, `SUPPORT_EMAIL` and `LEGAL_EFFECTIVE_DATE`. The text is a generic template: have it reviewed before relying on it.

## Go-live checklist

- [ ] `COMPANY_NAME`, `SUPPORT_EMAIL` and the privacy text reviewed; placeholder `LICENSE` reviewed
- [ ] Google, Meta and LinkedIn apps created and approved (Meta and LinkedIn need app review; apply early)
- [ ] Resend domain verified (invitations, password resets, scheduled reports)
- [ ] HTTPS domain, reverse proxy and firewall; `TRUST_PROXY=true`
- [ ] Docker image built and started; `/api/health` returns OK
- [ ] Daily backup scheduled and a restore tested
- [ ] Uptime monitoring on `/api/health`
- [ ] Channels connected and a first fetch completed

## Quick start (development)

```bash
# 1. PostgreSQL (any 14+). Example with Docker:
docker run -d --name dash-pg -e POSTGRES_USER=dash -e POSTGRES_PASSWORD=dash -e POSTGRES_DB=dashboard -p 5432:5432 postgres:16

# 2. App
npm install
cp .env.example .env     # set DATABASE_URL, AUTH_SECRET, SECRETS_ENCRYPTION_KEY, SETUP_TOKEN
npx prisma migrate deploy
npm run dev              # http://localhost:3000 -> /setup (enter SETUP_TOKEN) or: npm run set-password -- admin
```

Generate secrets with `openssl rand -base64 48`.

## Deploy with Docker (app + PostgreSQL)

```bash
cp .env.example .env     # fill in secrets, POSTGRES_PASSWORD, APP_BASE_URL=https://dashboard.example.com
docker compose up -d --build
docker compose logs -f dashboard   # migrations run on start; then GET /api/health
```

The compose file runs `postgres:16` (not published to the host, data in a named volume), the app (migrations + credential encryption on every start, non-root, health-checked) and an optional `scheduler` that calls the daily fetch and report endpoints. Put a TLS reverse proxy (Caddy / nginx / Traefik) in front of `127.0.0.1:3000` and set `TRUST_PROXY=true`.

## Deploy on a plain server

```bash
git clone <repo> && cd Marketing-Dashboard && npm ci
cp .env.example .env && $EDITOR .env     # DATABASE_URL -> your PostgreSQL
npx prisma migrate deploy && npm run build
npm run set-password -- admin     # then: npm run set-password -- team
NODE_ENV=production node .next/standalone/server.js     # behind systemd / pm2 + TLS proxy
```

Schedule the daily jobs (host cron):

```cron
15 6 * * *  curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://dashboard.example.com/api/cron/sync
30 6 * * *  curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://dashboard.example.com/api/cron/reports
45 2 * * *  cd /opt/dashboard && BACKUP_KEEP=14 npm run backup
```

Production refuses to start with weak or missing secrets, a non-PostgreSQL `DATABASE_URL`, or a non-https `APP_BASE_URL`.

## Deploy on Vercel (optional)

Docker is the primary, tested route. Vercel works too, but the app needs a PostgreSQL database that Vercel does not provide, so create one first (Neon, Supabase, RDS, ...).

1. **Database:** create a PostgreSQL database and keep its connection string (use the *pooled* / pgbouncer URL if the provider offers one).
2. **Migrate once** from your computer against that database: `DATABASE_URL="postgresql://..." npx prisma migrate deploy` (re-run after each update that adds a migration; Vercel builds do not run migrations).
3. **Import the repo** in Vercel (framework: Next.js; the default `npm run build` is correct) and set the environment variables from `.env.production.example`. Required: `DATABASE_URL`, `AUTH_SECRET`, `SECRETS_ENCRYPTION_KEY`, `CRON_SECRET`, `SETUP_TOKEN`, `APP_BASE_URL` (your `https://` Vercel or custom domain), `TRUST_PROXY=true`, `COMPANY_NAME`, `SUPPORT_EMAIL`. On serverless set `DATABASE_POOL_MAX=1`, so many function instances do not exhaust the database's connections.
4. **Scheduled fetch and reports:** Vercel Cron only sends GET requests, but `/api/cron/sync` and `/api/cron/reports` accept POST (with `Authorization: Bearer $CRON_SECRET` or `x-cron-secret`). Call them once a day from any scheduler that can POST (GitHub Actions, cron-job.org, a small server).
5. **Try it with sample data:** from your computer, `DATABASE_URL="postgresql://..." npm run seed-demo` (remove later with `-- --clear`). Do not use demo data for real customers.
6. **Backups** are your database provider's job on Vercel (point-in-time recovery or scheduled dumps); `npm run backup` needs `pg_dump` on a machine that can reach the database.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest against a throwaway PostgreSQL database (`TEST_DATABASE_URL`, default `postgresql://dash:dash@127.0.0.1:5432/dashboard_test`; its schema is recreated each run) |
| `npm run lint`, `npm run typecheck` | static checks |
| `npm run set-password -- admin` / `-- team` | set or replace a shared password (first setup, or when it was forgotten) |
| `npm run sync [-- LINKEDIN]` | run a fetch from the CLI |
| `npm run rotate-secrets` | encrypt plaintext / re-encrypt credentials with the current key |
| `npm run backup` / `restore -- <file>` | `pg_dump` backup (optionally AES-encrypted) / restore (needs `postgresql-client`) |
| `npm run seed-demo` / `-- --clear` | load / remove clearly-labelled demo channels with 90 days of sample metrics (local trials only; refuses in production) |
| `npm run db:clear-data` | wipe analytics, channels and AI settings (keeps the passwords) |

## How the numbers work

- **One row per channel per UTC day** (`ChannelDailyMetric`, unique `(channelId, date)`); fetching again overwrites that day, so totals never double count. Fields a connector didn't fetch are left alone; fields a platform doesn't provide are `null`.
- **`null` means "not provided"** and shows as "—" with a reason; cross-platform totals say which platforms they include. No estimates are ever stored.
- **Aggregation:** additive metrics are summed; followers = last known value; new followers = last − value before the range (fallback: reported daily gains); engagement rate = engagement ÷ impressions (Instagram: ÷ reach); bounce rate and session duration are session-weighted; GA4 "users" is the sum of daily active users.
- **Sources:** LinkedIn versioned REST API (`202607`, DAY granularity), Meta Graph API `v25.0` (current *views / media view* metrics), YouTube Analytics API v2 + Data API v3, GA4 Data API (`keyEvents`). Versions live in `src/lib/metrics/catalog.ts`.
- **Fetching:** a database lock prevents overlapping runs; 429/5xx retry with back-off; an auth error marks the channel **Needs reconnect** and emails the report recipients from Settings (also 7 days before a known expiry).

## Adding data by hand

Administrators can enter numbers manually under **Add data**, alongside what the fetch collects:

- **Social metrics** and **Website** (including traffic sources and landing pages): pick a channel and a day, fill what you know. Blank fields are left unchanged.
- **Posts**: add, edit and delete posts you entered by hand (fetched posts are not editable).
- **Import CSV**: download a template per data type, then paste or upload a `.csv`, `.xlsx` (first sheet with data) or text-based `.pdf` (a table is read from it; scanned/image PDFs are not supported). Excel and PDF files are converted to CSV text you can review and edit first. Press **Check file**, then **Import**. Every row is validated first; nothing is saved unless all rows are valid. Tick "Create channels that don't exist yet" to create channels from the file.

Manual days are marked **Manual** and a fetch never overwrites them. Saving over a fetched day turns it into a manual day (only the fields you typed change). Deleting a day removes it; a later fetch within its lookback window may fill it again. All changes are audited.

## Search Console data

Under **Add data → Search Console**, upload the `.zip` from Google Search Console (Performance → Export → Download CSV). You can upload as long a period as you like (a year or more), and upload again later for newer or older periods.

- **Daily totals** (clicks, impressions, CTR, average position) are stored per day. Importing overlapping periods just updates those days, so exports can be added in any order.
- **Queries, pages, countries, devices and search appearance** are stored together with the period they were exported for (Search Console only provides them per period, not per day). Each export keeps its own period, so you can compare, for example, this quarter's top queries with last quarter's.
- Only unfiltered **Web** exports are accepted, so the totals always describe the whole site.
- The **Search Console** page uses the date picker (including Last 12 Months and custom ranges up to two years) and compares with the previous period or the same dates a year earlier. A percentage change is only shown when the earlier period is almost fully covered by stored data.

## Connecting your channels

Use **Connect** next to a channel on *Pages & Fetch* (needs the OAuth app below), or paste credentials under **Advanced**. Redirect URIs to register: `{APP_BASE_URL}/api/oauth/{google|meta|linkedin}/callback`.

- **GA4 (recommended: service account):** create a service account + JSON key, enable the *Google Analytics Data API*, add the account's email as **Viewer** on the property, then paste the JSON under *Advanced* on a Website channel with the numeric property ID.
- **YouTube:** enable *YouTube Data API v3* and *YouTube Analytics API*, create an OAuth client (`GOOGLE_CLIENT_ID/SECRET`), add the channel ID (`UC…`) and press *Connect with Google*. An API key alone only returns the subscriber count.
- **Facebook / Instagram:** create a Meta app (`META_APP_ID/SECRET`), use the Page ID / Instagram Business account ID, press *Connect with Meta*. Needs `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic`, `instagram_manage_insights` (App Review for use beyond your own accounts). Instagram insights need ≥ 100 followers and ~30 days of daily history.
- **LinkedIn:** request the *Community Management API*, set `LINKEDIN_CLIENT_ID/SECRET`, enter the organization ID, press *Connect with LinkedIn* as a page admin. Refresh tokens are only issued to approved partners; otherwise reconnect when the token expires (you're emailed first).

## Security

**Access.** There are no personal accounts. The *team password* opens the dashboard for viewing; the *admin password* is also needed to add, change or remove anything (Add data, Pages, Access, Settings, AI provider). People who enter with the team password are asked "Are you an admin?" and can continue as a viewer. Both passwords are changed under **Access**; changing one signs out everyone who used it, so change them when someone leaves. Because passwords are shared, the audit log shows *admin* or *viewer*, not a person.

scrypt-hashed passwords (12+ chars, common words rejected) · lockout after 20 wrong passwords per IP in 15 minutes, counted in the database so it holds on serverless · `SETUP_TOKEN` (or the CLI) to set the first admin password · sessions revocable via `sessionVersion` with 1 h tokens silently refreshed up to 12 h · `__Host-` HTTP-only session cookie · API tokens encrypted (AES-256-GCM, key id, rotation via `SECRETS_ENCRYPTION_KEY_PREVIOUS` + `npm run rotate-secrets`) · per-request nonce CSP, HSTS and other headers · `Origin` check on mutating requests · signed idempotent Safepay / Lemon Squeezy webhooks and redirects (server-side pricing, amount-mismatch rejection) · constant-time secret checks · API keys stored as hashes · audit log of sign-ins, password changes and data changes · structured JSON logs with credentials redacted · production config validation. Set `TRUST_PROXY=true` only behind a proxy that overwrites `X-Forwarded-For`, and back up `SECRETS_ENCRYPTION_KEY` (without it stored tokens can't be decrypted).

## Operations

- **Backups:** `npm run backup` → `backups/dashboard-<timestamp>.dump` (`BACKUP_ENCRYPTION_KEY` encrypts, `BACKUP_KEEP=N` prunes). **Restore:** stop the app, `npm run restore -- <file>`, start the app. Also keep `.env`. **With Docker Compose** run `docker compose exec dashboard npm run backup`: it writes to the mounted host folder (`./backups`, or `BACKUP_HOST_DIR`).
- **Key rotation:** set the new `SECRETS_ENCRYPTION_KEY`, move the old one to `SECRETS_ENCRYPTION_KEY_PREVIOUS`, run `npm run rotate-secrets`, then drop the old key.
- **Migrations:** `npx prisma migrate dev --name …` in development, `npx prisma migrate deploy` in production; never `db push` a shipped schema. This repository starts from a single PostgreSQL baseline migration (an earlier SQLite prototype is not migrated automatically).

## Data & privacy

Stored: team accounts (scrypt hashes), encrypted channel credentials, daily platform metrics, posts and their metrics, GA4 aggregates, audit log. Sent out: aggregate selected-period metrics to the configured AI provider (never post text or credentials), email content to Resend, and API calls to the platforms. Removing a channel deletes its data; `npm run db:clear-data` wipes everything except the owner.

## Licence

Proprietary notice in [LICENSE](LICENSE) (internal use by NETS International): review it before relying on it.

## Google Analytics data

**Add data → Google Analytics** takes the CSV from GA4 *Reports → Reports snapshot → Share → Download file → CSV*.
The **Traffic acquisition** report (*Reports → Acquisition → Traffic acquisition → Share → Download CSV*) adds engaged sessions, key events and engagement time per channel. The Website page shows engagement rate and a per-channel bounce rate (100 − engagement rate, which is how GA4 defines it) next to them. GA4 gives the overall bounce rate only for a whole period, never per day.

**Add data → Facebook files** takes the daily CSVs from Meta Business Suite *Insights* (Views, Visits, Link clicks, Follows, Interactions; Meta saves them as UTF-16, which is handled). Select all of them at once. Views fill impressions, Visits page visits, Link clicks clicks, Follows new followers and Interactions engagement. Meta gives no running follower total, so Followers stays empty. The Meta *Content* export (one row per post, lifetime numbers) can be selected with them: posts appear in Top posts. **Add data → YouTube files** takes the YouTube Studio *Export current view* zips (Content, Traffic source, Geography; select them together). Daily views feed the date picker and videos become Top videos; watch time, subscribers and the source/country/video tables are whole-period numbers, shown in the YouTube period report. **Add data → Instagram files** works the same way for the Instagram exports (also Reach); days missing from the Follows file count as 0 and Meta's negative corrections count as 0.
Daily active and new users are stored per date (shown on the Website page and filterable by date range; days that already
hold fetched or hand-entered numbers are kept). Tables GA4 only gives for a whole period (channels, countries, pages,
events, key events, overall bounce rate) are stored with their period and shown in "Google Analytics period report".
This export has no per-day sessions, bounce rate or key events; use a GA4 Explore export (Date × metrics) for those.

## LinkedIn page exports

**Add data → LinkedIn files** takes a .zip of LinkedIn page analytics exports (old Excel `.xls`): one folder per page holding
its `..._content_...` and `..._followers_...` files. Each folder becomes its own LinkedIn page (rename it before importing).
Stored: daily impressions, unique impressions, clicks, reactions, comments, reposts, new followers; every post with its
lifetime numbers (a boosted post uses LinkedIn's Total row); and the follower breakdown (location, job function,
seniority, industry, company size) shown on the LinkedIn page. Days already holding fetched or hand-entered numbers are kept.

YouTube exports also fill daily metrics: each Studio zip whose Totals.csv holds a chart metric (Views, Watch time, Subscribers, Likes, Average view duration…) adds that metric by day, and the Traffic source and Geography zips add daily views per source and country, so those tables follow the date picker. Facebook and Instagram cards for likes, comments, shares and saves fall back to lifetime totals of the posts published in the selected period (marked "(posts)").
