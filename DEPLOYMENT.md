# Deployment: from an empty AWS account to production

Target region: AWS Africa (Cape Town), `af-south-1`, with the Lagos Local Zone for
latency-sensitive services (PRD §40, §46). Infrastructure is Terraform (`infra/terraform`).

> Going live is a configuration change, never a code change. The same build that passes
> staging is the one deployed. Every live value is read from environment variables or the
> secrets store.

## Outline (to be completed in Phase 0 P0-03 and Phase 5)

1. Bootstrap Terraform state (S3 + DynamoDB lock).
2. `terraform apply` per environment: VPC, RDS PostgreSQL (Multi-AZ), ECS Fargate (API),
   S3 (evidence) + CloudFront, KMS, Secrets Manager.
3. CI/CD (GitHub Actions, §45): verify, build, preview per PR, end-to-end on merge,
   staging deploy on merge to `main`, production deploy on manual approval with health
   check and automatic rollback.
4. Secrets: WhatsApp (Meta Cloud API), Paystack, Postmark, AI, JWT, database URL.
5. Health check: `/v1/health` returns the build commit within 60 seconds of deploy.

Full runbook lands with Phase 0 infrastructure.

## First production deploy (any host)

Applies to any host until the AWS stack lands: web on Vercel, API on a container platform
(Render, Railway, Fly) or a VPS, plus managed PostgreSQL 16.

**API host constraints**
- Exactly **one** instance. The job scheduler and the rate limiter assume a single process.
- A persistent disk mounted at `UPLOADS_DIR`, or CMS uploads are lost on every redeploy.
- Install with dev dependencies (`prisma` and `tsx` are dev dependencies): run
  `pnpm install --frozen-lockfile` **without** `NODE_ENV=production` set at install time,
  then set `NODE_ENV=production` for the running process.
- Build: `pnpm --filter @kiataker/api... build`. Start: `pnpm --filter @kiataker/api start`.

**Environment** (see `.env.example` for every variable)
- `NODE_ENV=production`, `DATABASE_URL`, `API_BASE_URL`, `WEB_BASE_URL`, `API_PORT`.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`: two different random values of 32+ characters.
  The API refuses to start otherwise. `JWT_ACCESS_SECRET` also encrypts stored personal data:
  never change it after the first deploy.
- Leave `DEV_TOOLS` unset. In production the simulator, echoed one-time codes and test payment
  completion are switched off and answer 404.
- `RATE_LIMIT_MAX=600`, `RATE_LIMIT_AUTH_MAX=20`.

**Vercel (web)**: root directory `apps/web`; set `API_BASE_URL` before the first build. It is
compiled into the browser bundle, so changing it needs a redeploy.

**Database, once**
1. `pnpm --filter @kiataker/db migrate:deploy`
2. Create reference data and the first super-admin (never run `seed`, which is dev data with a
   published password):
   ```
   JWT_ACCESS_SECRET=<same as the API> \
   BOOTSTRAP_ADMIN_EMAIL=<email> BOOTSTRAP_ADMIN_PASSWORD=<12+ chars> BOOTSTRAP_ADMIN_NAME=<name> \
   pnpm --filter @kiataker/db seed:prod
   ```
   Sign in at `/admin`, add the team, then delete the `BOOTSTRAP_ADMIN_*` values.

**Domains**

| Address | Serves | Where it is set |
| --- | --- | --- |
| `kiataker.ng` (and `www.kiataker.ng`) | Landing page and website chat | Vercel project → Settings → Domains |
| `admin.kiataker.ng` | Admin (opens straight into `/admin`) | Same Vercel project → Settings → Domains |
| `kiataker-api.onrender.com` | API | Render service `kiataker-api` |

One Vercel project serves both hosts. `apps/web/src/middleware.ts` opens the admin on
`admin.kiataker.ng` and sends `kiataker.ng/admin` there. DNS is at DomainKing (HostAfrica), under
DNS Management for `kiataker.ng`: an `A` record for `@` and a `CNAME` for `www` and for `admin`,
with exactly the values Vercel shows for each domain. Leave the MX and TXT records alone (email
forwarding through ImprovMX).

On Render, set `WEB_BASE_URL=https://kiataker.ng` on `kiataker-api` (links in messages point
there). The API accepts browser calls from `WEB_BASE_URL`, its `www.` and `admin.` hosts, and the
comma-separated `CORS_ORIGINS` (render.yaml lists the Vercel preview address too).

**Website chat and the agent**

Every "Chat with Kiataker" button and the phone on the landing page open the website chat. It runs
the same conversation agent as WhatsApp against the live API, so landlords who onboard there appear
in the admin under Landlords, with their properties, tenancies and the full conversation; the
conversation is also in the Support inbox.

- **Claude key.** In the admin, open Integrations & keys (`/admin/ai`), choose Anthropic Claude
  and `claude-sonnet-5-5`, paste the Anthropic API key and save. The agent switches on at once,
  with no redeploy. Without a key the chat falls back to the guided menus.
- **Identity.** The browser keeps a random session id; that, not a phone number, is the visitor's
  identity, so a visitor only ever reaches the conversation their browser started. A phone number
  typed in the website chat is stored on the landlord's profile, unverified, and never claims a
  WhatsApp identity. The endpoint (`POST /v1/chat/web/message`) is limited to 20 messages a minute
  per IP and 1,000 characters a message.
- **When WhatsApp is live**, set `CHAT_OPENS_WHATSAPP=true` on Vercel and redeploy if the site's
  buttons should open WhatsApp instead. The agent itself needs no change: the WhatsApp webhook runs
  the same agent.
- **Free plan.** On Render's free plan the API sleeps after about 15 minutes idle, so the first
  chat message (and the first page load) after a quiet spell takes 30 to 60 seconds. Upgrade
  `kiataker-api` to Starter before a demo or real traffic.

**Kiana in the app**

The landlord app has the same agent: a Chat with Kiana card on Home, a floating button on every
tab, and a Chat with Kiana button on the sign-in screen for people with no account yet.

- **Signed in** (`/v1/me/chat/...`), the login is the identity, so Kiana knows who the landlord is
  from the first message. The app shows their whole conversation with Kiana, on WhatsApp, the
  website and the app, and Kiana remembers all of it on every channel. Options shown on another
  channel can't be tapped in the app.
- **Before sign-in** (`/v1/chat/app/guest/...`), it works like the website chat, on a random
  session id the API issues. The phone forgets that chat at sign-in and sign-out.
- **Switch.** The `channel.app` control (created on by a migration) turns the app chat off without
  touching WhatsApp. Messages are limited to 30 a minute per landlord or chat.
- App conversations are in the Support inbox as "App chat", and staff replies show in the app.

**Then** go live on WhatsApp ([GO-LIVE-WHATSAPP.md](GO-LIVE-WHATSAPP.md)) and Paystack (keys in
`/admin/ai`, webhook `{API_BASE_URL}/v1/payments/webhook`).
