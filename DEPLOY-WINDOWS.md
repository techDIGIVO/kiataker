# Kiataker — deploy & store-push guide (Windows)

This package is the full Kiataker monorepo: the API (NestJS), the web/admin app (Next.js), the
landlord mobile app (Expo / React Native), and the shared packages. It is a clean source tree with
**no `node_modules`, no build output, and no secrets** (`.env.local` is intentionally excluded).
You install dependencies, provide your own configuration, build, and run. Everything here works on
Windows; a Mac is **not** required, including for the iOS App Store build (EAS builds in the cloud).

If you prefer macOS/Linux, the same steps apply; use the `scripts/*.sh` helpers there if you like.
On Windows, use the `pnpm` commands below (the `.sh` scripts are for macOS/Linux only).

---

## 1. Prerequisites (install once)

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | **22 LTS** | https://nodejs.org — includes `--env-file` support used by the API. |
| pnpm | 9+ | `npm install -g pnpm` (this is a pnpm workspace; do not use npm/yarn to install). |
| PostgreSQL | 16 | https://www.postgresql.org/download/windows/ — note the superuser you create. |
| Git | any | Optional for running; useful for version control and EAS. |
| EAS CLI | latest | `npm install -g eas-cli` — only for the mobile store builds (section 6). |

Verify the toolchain after install:
```
node scripts/preflight.mjs
```

---

## 2. Install dependencies

From the unzipped project root (the folder with `pnpm-workspace.yaml`):
```
pnpm install
```

---

## 3. Configure environment

Copy the template and fill it in. In PowerShell:
```
Copy-Item .env.example .env.local
```
Open `.env.local` and set at least:
- `DATABASE_URL` and `SHADOW_DATABASE_URL` — point at your PostgreSQL (change the user, host, port,
  and database names to match your install). Example:
  `postgresql://postgres:YOURPASSWORD@localhost:5432/kiataker_dev?schema=public`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — set long random strings for any non-local environment.
- Adapters (`WHATSAPP_ADAPTER`, `PAYMENTS_ADAPTER`, `AI_ADAPTER`, `STORAGE_ADAPTER`) — keep `fake`
  / `local` to run without external providers; switch to the real ones (Meta / Paystack / S3) with
  their keys when going live. Going live is a configuration change, not a code change.

> Never commit `.env.local` or paste real secrets into `.env.example`.

---

## 4. Database

Create the two databases (names must match your `.env.local`). Using the PostgreSQL `psql` shell or
pgAdmin:
```
CREATE DATABASE kiataker_dev;
CREATE DATABASE kiataker_shadow;
```
Then generate the client, apply migrations, and (optionally) seed demo data:
```
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```
`pnpm db:migrate` applies the committed migrations without touching existing data. Use `pnpm db:seed`
only on a fresh database you are happy to fill with demo content.

---

## 5. Build, verify, and run (API + web)

Build everything:
```
pnpm build
```
> If a previous shell set `NODE_ENV=development`, open a fresh terminal before `pnpm build` — the web
> production build must not run with `NODE_ENV=development` in the environment.

Run the full quality gate (type-check, lint, copy lint, tests, migration-drift):
```
pnpm verify
```

Run the API (port from `.env.local`, default 4000):
```
node --env-file=.env.local apps/api/dist/main.js
```
Health check: open `http://localhost:4000/v1/health` (expects `{"status":"ok"}`).

Run the web/admin app (after `pnpm build`):
```
pnpm --filter @kiataker/web start
```
It serves on `http://localhost:3000`.

---

## 6. Push the mobile app to the App Store and Google Play

The full, step-by-step runbook is **`apps/mobile/store/SUBMISSION.md`** — follow it. The short shape:

1. One-time: `eas login`, then from `apps/mobile` run `eas init` and `eas update:configure`
   (these fill the `projectId` / updates URL placeholders in `app.json`). Commit the result.
2. Build in the cloud (no Mac needed):
   ```
   cd apps/mobile
   eas build --profile production --platform ios
   eas build --profile production --platform android
   ```
3. Submit:
   ```
   eas submit --profile production --platform ios
   eas submit --profile production --platform android
   ```

Store listing copy, the privacy policy to host, and both stores' privacy questionnaires are in
`apps/mobile/store/` (`listing.md`, `privacy-policy.md`, `SUBMISSION.md`).

**Accounts you must hold** (cannot be done from this code): Apple Developer, Google Play Developer,
and an Expo (EAS) account. EAS prompts for the APNs key (iOS push) and signs the Android build;
let it manage these. Confirm the production API URL in `apps/mobile/eas.json`
(`https://api.kiataker.ng`) is deployed and reachable over HTTPS before you ship.

---

## 7. Windows notes

- Use **PowerShell** or **Command Prompt**. The helper scripts under `scripts/` ending in `.sh` are
  macOS/Linux only; every workflow above has a `pnpm` equivalent that runs on Windows.
- `node --env-file=...` needs Node 20.6+; Node 22 LTS is assumed.
- If you use Git on Windows, set `git config --global core.autocrlf false` before cloning/committing
  so line endings stay as shipped (LF).
- The iOS build does **not** require a Mac: `eas build` compiles on Expo's macOS cloud workers.

---

## 8. What's in this package

- `apps/api` — NestJS API (the engine the mobile app and web talk to).
- `apps/web` — Next.js web + admin.
- `apps/mobile` — Expo landlord app, with `store/` submission assets.
- `packages/*` — shared contracts, design tokens, copy registry + lint, domain, db (Prisma schema +
  migrations).
- `scripts/*` — setup, verify, preflight, packaging, smoke.
- `.env.example` — the configuration template (copy to `.env.local`).

Excluded on purpose: `node_modules` (run `pnpm install`), build output (`dist`, `.next`), `.git`,
and `.env.local` (secrets). Nothing here contains credentials.
