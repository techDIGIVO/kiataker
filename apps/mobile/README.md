# Kiataker — Landlord app (`@kiataker/mobile`)

The native iOS + Android companion app for landlords (PRD Release 2 / Phase 6). It
runs on the **same API** as web and WhatsApp — WhatsApp stays the conversational
surface; this app is the rich one (decisions, portfolio, statements, documents,
push, offline capture). There is no landlord **web** app by design.

## Stack

- **Expo SDK 58** (React Native 0.88, React 19.3), **expo-router** (file-based routing)
- **@tanstack/react-query** for data fetching/caching (offline-ready)
- **expo-secure-store** for tokens (device keychain), **expo-notifications** for push
- Shared `@kiataker/contracts` (zod DTOs — one source of truth with the API) and
  `@kiataker/tokens` (the brand design system, shared with web + PDFs)
- TypeScript strict; Metro wired for the pnpm monorepo (`metro.config.js`)

## Architecture

```
app/                     expo-router routes
  _layout.tsx            providers (SafeArea, React Query, Auth) + font gate
  index.tsx              auth-aware redirect
  (auth)/                sign-in (WhatsApp/Email OTP) + verify
  (tabs)/                Decisions · Portfolio · Money · Documents · Account
src/
  theme/                 tokens bridge (from @kiataker/tokens) + fonts
  ui/                    design-system primitives + screen scaffolding
  lib/api/               typed client (bearer + refresh) + endpoints (zod-validated)
  lib/auth/              token keychain storage + session provider
  lib/query/             React Query client
```

Every API response is parsed through a zod schema at the boundary, so malformed
data fails loud instead of flowing into the UI. The client refreshes the access
token on a 401 (concurrency-safe) and forces sign-out if refresh fails.

## Run it

```bash
pnpm install                      # from the repo root
pnpm --filter @kiataker/mobile start
```

Then press `i` (iOS simulator) or `a` (Android emulator), or scan the QR with Expo Go.

### Point it at an API

Set `EXPO_PUBLIC_API_BASE_URL` (defaults to `http://localhost:4000`):

| Target | Value |
| --- | --- |
| iOS simulator → local API | `http://localhost:4000` |
| Android emulator → local API | `http://10.0.2.2:4000` |
| Physical device → local API | `http://<your-LAN-ip>:4000` |
| Staging / production | the deployed API URL |

In local/fake mode the API returns the OTP as `devCode`, which the verify screen
shows and pre-fills, so you can sign in without live WhatsApp/email delivery.

## Checks

```bash
pnpm --filter @kiataker/mobile typecheck
pnpm --filter @kiataker/mobile exec expo export -p ios -o /tmp/kt-ios   # bundle check
```

## Build status (staged)

- **Stage 1 — Foundation + Auth + Decisions** ✅ scaffold, OTP sign-in, Action Centre on live data
- **Stage 2 — Portfolio + Money** ✅ properties/tenancies lists + property detail, rent statement, collect-rent hand-off (BP-07)
- **Store-readiness** ✅ brand icon/splash/adaptive (`scripts/gen-assets.mjs`), EAS profiles (`eas.json`), submission runbook (`SUBMISSION.md`) — see it to publish
- **Stage 3 — Documents/Notices + Push** ✅ documents/notices screen; Expo push adapter + device registration + notification-queue wiring (fail-closed behind `channel.push`)
- **Stage 4 — Offline capture** ⬜
