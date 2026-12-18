# Maestro end-to-end flows

These are black-box UI flows for the landlord app, run with
[Maestro](https://maestro.mobile.dev) against a **dev build** of the app.

## Flows

- `landlord-signin.yaml` — sign in with WhatsApp OTP → Decisions → sign out.

## Prerequisites

1. The API running locally with seed data (fake OTP adapter):
   ```sh
   pnpm db:seed
   node --env-file=.env.local apps/api/dist/main.js   # or: pnpm --filter @kiataker/api dev (with env)
   ```
   The flow signs in as the seeded Day-0 landlord `+2348030000001` (Adaeze Okafor).
   With the fake adapter the verify screen prefills the dev code, so no real SMS/OTP
   is needed.

2. A dev build installed on a running iOS Simulator or Android emulator, pointed at
   the local API:
   ```sh
   # iOS simulator dev build via EAS (or a local `expo run:ios`)
   EXPO_PUBLIC_API_BASE_URL=http://localhost:4000 npx expo run:ios
   ```

3. Maestro installed:
   ```sh
   curl -Ls https://get.maestro.mobile.dev | bash
   ```

## Run

```sh
maestro test apps/mobile/.maestro/landlord-signin.yaml
```

## CI

Maestro Cloud / a self-hosted runner can execute the same YAML against a built
`.app` / `.apk` artifact. Keep flows black-box (match on visible copy and the few
`testID`s the screens expose, e.g. `signin-phone`) so they survive refactors.
