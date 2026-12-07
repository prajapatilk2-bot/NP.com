# NutroPact — Deployment Guide

Free-tier production stack (₹0/month):

| Layer | Service | Notes |
|---|---|---|
| Storefront | Vercel (Hobby) | Next.js, `apps/storefront` |
| Admin | Vercel (Hobby) | Next.js, `apps/admin` |
| API | Render (Free, Docker) | NestJS, `apps/api`, sleeps after 15 min idle |
| Database | Neon (Free) | Postgres 16 |
| Redis | Upstash (Free) | TLS `rediss://` URL |
| Images | Cloudinary (Free) | Admin uploads via `/admin/uploads/:folder` |

## Prerequisites

- A GitHub account with this repository pushed to it.
- Accounts on Neon, Upstash, Cloudinary, Render, Vercel and UptimeRobot.
- Node 20 and pnpm 10.28 locally (only needed for the first-admin step).
- `openssl` to generate secrets.

Generate the secrets once and store them in a password manager:

```bash
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 32   # JWT_REFRESH_SECRET
openssl rand -hex 32   # APP_ENCRYPTION_KEY
```

> **Back up `APP_ENCRYPTION_KEY`.** It encrypts integration credentials (WhatsApp, Shiprocket, Google, ads) and 2FA secrets stored in the database. If you lose it, those values cannot be decrypted and must be re-entered. Never change it after go-live without a re-encryption plan. Never commit it.

## Step 1 — Neon (Postgres)

1. Create a project, Postgres **16**, region closest to Render (Singapore).
2. From **Connection Details** copy two URLs:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`. Append `?sslmode=require&pgbouncer=true&connection_limit=5`.
   - **Direct** (no `-pooler`) → `DIRECT_URL`. Append `?sslmode=require`. Used only for migrations.

## Step 2 — Upstash (Redis)

1. Create a Redis database in the region closest to Render.
2. Copy the TLS endpoint, `rediss://default:<password>@<host>:6379` → `REDIS_URL`.
3. Free tier is limited to ~10K commands/day. Queues (Bull) and rate limiting poll Redis, so watch usage in the Upstash dashboard; move to pay-as-you-go if you hit the cap.

## Step 3 — Cloudinary

1. Create an account and note the cloud name, API key and API secret.
2. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in Render (Step 4). Admin uploads go to `POST /api/v1/admin/uploads/:folder` (`products`, `testimonials`, `blog`, `avatars`), are signed with the API secret, and return the Cloudinary HTTPS URL to store. Nothing is written to the API's disk. Without these variables the endpoint returns 503.

## Step 4 — Render (API)

1. **New → Blueprint**, select this repo. Render reads `render.yaml` and creates `nutropact-api` (Docker, free, Singapore, health check `/health`).
2. Fill the `sync: false` variables when prompted:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon pooled URL (Step 1) |
| `DIRECT_URL` | Neon direct URL (Step 1) |
| `REDIS_URL` | Upstash URL (Step 2) |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | generated above |
| `APP_ENCRYPTION_KEY` | generated above (64 hex chars) |
| `STOREFRONT_URL`, `ADMIN_URL`, `FRONTEND_URL` | set after Steps 5–6 (temporary `https://example.com` is fine now) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | from Razorpay dashboard |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | from Cloudinary dashboard (Step 3) |

3. Deploy. On start the container runs `scripts/db-migrate.sh` (`prisma migrate deploy` against `DIRECT_URL`) and then the API. If migrations fail the container exits and the previous deploy stays live.
4. Verify: `curl https://<service>.onrender.com/health` → `{"status":"ok","db":"ok",...}`.
5. All API routes live under `https://<service>.onrender.com/api/v1`.

Payment gateway (Razorpay / Cashfree / PayU / CCAvenue), SMS (MSG91 / Fast2SMS / Twilio) and WhatsApp (Meta / AiSensy / Wati / Interakt) provider choice and credentials are set in the admin panel too (Integrations → Payments / SMS / WhatsApp); switching provider is instant. Set `API_PUBLIC_URL` to the API's public URL so PayU/CCAvenue/Cashfree return and webhook URLs are correct. The matching env vars in `.env.example` are an optional fallback only. For Cashfree add `https://<api-host>/api/v1/payments/webhook` as a webhook in its dashboard (same secret as `CASHFREE_WEBHOOK_SECRET`); PayU/CCAvenue need no webhook setup (return URL is sent per payment). CCAvenue refunds are manual.

WhatsApp, Shiprocket, Google and ad-platform credentials are **not** environment variables; they are entered in the admin panel (Settings → Integrations) and stored encrypted.

## Step 5 — Vercel (storefront)

1. **Add New Project**, import the repo, set **Root Directory** to `apps/storefront`. `vercel.json` supplies install/build commands.
2. Environment variables (dashboard, Production):
   - `NEXT_PUBLIC_API_URL` = `https://<render-host>/api/v1`
   - `API_INTERNAL_URL` = `https://<render-host>/api/v1`
   - `NEXT_PUBLIC_STOREFRONT_URL` = your storefront URL (set after first deploy, then redeploy)
   - Any other `NEXT_PUBLIC_*` listed in `.env.example`.
3. Deploy. Never put secrets in `NEXT_PUBLIC_*` variables — they ship to browsers.

## Step 6 — Vercel (admin)

1. Add a second project from the same repo, Root Directory `apps/admin`.
2. Environment variables:
   - `NEXT_PUBLIC_ADMIN_API_URL` = `https://<render-host>/api/v1`
3. Deploy.

## Step 7 — Update CORS / URLs

In Render set `STOREFRONT_URL`, `ADMIN_URL` and `FRONTEND_URL` to the real Vercel URLs (no trailing slash), then redeploy the API. Update `NEXT_PUBLIC_STOREFRONT_URL` in Vercel and redeploy the storefront.

Razorpay webhook: in the Razorpay dashboard add `https://<render-host>/api/v1/payments/webhook` with events `payment.captured`, `payment.failed`, `refund.processed`, using the same secret as `RAZORPAY_WEBHOOK_SECRET`.

## Step 8 — UptimeRobot

Create an HTTP(s) monitor on `https://<render-host>/health` every 5 minutes. This also keeps the free Render instance from sleeping most of the time. (`/health` returns HTTP 200 even when degraded; set a **keyword** monitor for `"status":"ok"` to alert on DB failures.)

## Step 9 — First admin login

There is no sign-up UI. Create the first admin from your machine against Neon's **direct** URL:

```bash
DATABASE_URL="<neon direct url>" \
SEED_ADMIN_ONLY=true \
SEED_ADMIN_EMAIL="you@example.com" \
SEED_ADMIN_PASSWORD="<min 12 chars>" \
pnpm db:seed
```

This seeds only the admin (no demo data). Log in at the admin URL. In production 2FA is enforced by default (`ADMIN_ENFORCE_2FA`); complete setup at `/security/2fa` and store the recovery codes.

**Locked out of 2FA?** Run in the Neon SQL editor:

```sql
UPDATE "AdminUser" SET "twoFaEnabled" = false, "twoFaSecret" = null WHERE email = 'you@example.com';
DELETE FROM "Settings" WHERE key = 'admin.totp_secret.<adminId>';
```

## Step 10 — Configure integrations

In the admin panel: store details, shipping (Shiprocket), WhatsApp, Google Places/Merchant, ad pixels, SMTP, etc. Everything is stored encrypted using `APP_ENCRYPTION_KEY`.

## Step 11 — Branch protection

GitHub → Settings → Branches → rule for `main`: require a pull request, and require status checks **typecheck**, **build** and **test** (from `.github/workflows/ci.yml`) to pass. Render and Vercel auto-deploy from `main`.

## Costs

| Service | Plan | Monthly |
|---|---|---|
| Vercel ×2 | Hobby | ₹0 |
| Render | Free web service | ₹0 |
| Neon | Free | ₹0 |
| Upstash | Free | ₹0 |
| Cloudinary | Free | ₹0 |
| UptimeRobot | Free | ₹0 |
| GitHub Actions | Free (public) / 2,000 min (private) | ₹0 |
| **Total** | | **₹0** |

Free-tier caveats: Render sleeps after 15 min idle (cold start ~30–60 s) and has 512 MB RAM; Neon free storage is 0.5 GB; Upstash 10K commands/day; Vercel Hobby is non-commercial by Vercel's terms — move to Pro for a commercial store.

## Troubleshooting

- **Render deploy loops / exits at start:** check logs for `[deploy] Running database migrations...`. A bad `DIRECT_URL` or a Neon project that is suspended causes exit 1. Open the Neon dashboard to wake it.
- **API crashes with a startup validation error:** a required env var is missing or invalid (`APP_ENCRYPTION_KEY` must be 64 hex chars; JWT secrets must be set). The message names the variable.
- **Out of memory on Render:** `NODE_OPTIONS=--max-old-space-size=400` is preset; avoid running heavy jobs concurrently.
- **Prisma "too many connections":** make sure `DATABASE_URL` is the pooled URL with `connection_limit=5`.
- **CORS errors in browser:** `STOREFRONT_URL` / `ADMIN_URL` must exactly match the browser origin (scheme + host, no trailing slash).
- **Redis errors / queues stall:** Upstash daily command cap reached, or `REDIS_URL` uses `redis://` instead of `rediss://`.
- **Vercel build fails with "workspace" errors:** Root Directory must be `apps/storefront` or `apps/admin`, and "Include source files outside of the Root Directory" must be enabled.
- **Upload returns 503:** the three `CLOUDINARY_*` variables are not set on Render. **Upload returns 400:** unsupported file type (jpeg/png/webp/gif; mp4/webm only in `testimonials`) or wrong folder.
- **Razorpay webhooks rejected:** secret mismatch between Razorpay and `RAZORPAY_WEBHOOK_SECRET`.
- **CI `test` job fails:** download the `suite-logs` artifact from the failed run; each suite writes its own log.
