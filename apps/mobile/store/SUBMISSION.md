# Kiataker mobile — store submission runbook

This is the operational guide to take `apps/mobile` from the current repo state to live on the
Apple App Store and Google Play. Everything that can be done in code is done; the steps below are
the account setup, builds, and store-console entries that only an account holder can complete.

Legend: ✅ done in the repo · 🟩 needs a client account / credential · ▶️ a command to run.

---

## 0. What is already done in the repo ✅

- App config (`app.json`): name **Kiataker**, bundle id **`ng.kiataker.app`** (iOS + Android),
  version **1.0.0**, icon / splash / adaptive icon, Face ID permission string, notification colour,
  iOS **privacy manifest** (required-reason APIs, tracking = false), encryption declaration
  (`ITSAppUsesNonExemptEncryption = false`), `runtimeVersion` (appVersion policy), updates URL.
- **In-app account deletion** (App Store Guideline 5.1.1(v)): Account > Legal > Delete account.
  Anonymises personal data, revokes every session, removes push devices; legally-retained records
  are kept and disclosed. Proven end to end.
- **Copy** conforms to PRD §39 (no em dashes, no banned terms); the copy lint now covers the app.
- **EAS profiles** (`eas.json`): development (simulator), preview (internal, Android APK),
  production (store builds, auto-increment).
- Store **listing copy** (`store/listing.md`) and **privacy policy** (`store/privacy-policy.md`).

The only app-config values left as placeholders are the ones EAS generates for you:
`extra.eas.projectId` and `updates.url` — step 2 fills them automatically.

---

## 1. Accounts and credentials you need 🟩

| Item | Where | Notes |
| --- | --- | --- |
| Apple Developer Program | developer.apple.com | Paid, USD 99/yr. Gives the Team ID. |
| App Store Connect app record | appstoreconnect.apple.com | Create an app with bundle id `ng.kiataker.app`. Gives the ASC App ID. |
| Google Play Developer | play.google.com/console | One-time USD 25. |
| Play service account JSON | Play Console > API access | For `eas submit`. Save as `apps/mobile/play-service-account.json` (git-ignored; never commit). |
| Expo (EAS) account | expo.dev | Free tier builds in the cloud. |
| Production API | your infra | `https://api.kiataker.ng` must be live, TLS valid, and reachable from mobile networks before you ship. Confirm, or change the URL in `eas.json`. |

Push credentials (APNs key for iOS, FCM for Android) are created and uploaded during the build /
submit steps below; EAS prompts for them.

---

## 2. One-time EAS project setup ▶️ 🟩

From `apps/mobile`, signed in to EAS (`eas login`):

```bash
eas init
```
This creates the EAS project and writes the real `extra.eas.projectId` into `app.json`, replacing
the placeholder. Then wire OTA updates (also fills `updates.url`):

```bash
eas update:configure
```

Commit the resulting `app.json` change.

---

## 3. Builds ▶️ 🟩

**Android internal test (fastest device check):**
```bash
eas build --profile preview --platform android
```
Produces an `.apk` you can install directly on an Android phone (see "Testing on a real device").

**Production store builds:**
```bash
eas build --profile production --platform ios
eas build --profile production --platform android
```
iOS produces an `.ipa` for TestFlight / App Store; Android produces an `.aab` for Play. EAS will
prompt to create and store the APNs key and the Android keystore the first time — let it manage
them.

---

## 4. Submit ▶️ 🟩

Fill the real values in `eas.json` under `submit.production.ios`
(`appleId`, `ascAppId`, `appleTeamId`) and make sure `play-service-account.json` is in place, then:

```bash
eas submit --profile production --platform ios
eas submit --profile production --platform android
```

iOS lands in TestFlight / App Store Connect; Android lands in the Play internal track (promote it to
production in the console when ready).

---

## 5. Testing on a real device (no simulator on this machine)

This Mac cannot run the iOS Simulator or an Android emulator, so verify on a physical phone:

- **Android (easiest):** run the `preview` build (step 3), download the `.apk` from the EAS build
  page, and install it on an Android phone (allow installs from unknown sources). It points at the
  staging API by default (`eas.json` > preview).
- **iOS:** use **TestFlight**. Submit a build (step 4), then add the phone's Apple ID as an internal
  tester in App Store Connect and install via the TestFlight app.
- **Either, during active development:** `npx expo start` and open in **Expo Go** on the phone
  (same Wi-Fi), pointing `EXPO_PUBLIC_API_BASE_URL` at this machine's LAN address.

> If you want me to drive an on-device smoke test, connect the phone / share a TestFlight or Expo Go
> session and I will walk the sign-in > decisions > delete-account flow with you.

---

## 6. Apple "App Privacy" questionnaire (App Store Connect)

The app uses **no tracking** and **no third-party analytics or ads**. Declare:

- **Data used to track you:** none.
- **Data linked to you** (collected, tied to identity, used for App Functionality only — not
  tracking, not advertising):
  - Contact Info: **Name**, **Phone Number**, **Email Address**.
  - User Content: **Other User Content** (property, tenancy, document and issue records the user
    creates).
  - Identifiers: **Device ID** (push notification token).
  - Financial Info: **Other Financial Info** (rent amounts recorded; the app records figures but
    does not process payments in-app).
- **Data not linked to you:** none.
- Purpose for each: **App Functionality**. Not used for tracking, advertising, or analytics.

---

## 7. Google Play "Data safety" form (Play Console)

- **Does your app collect or share user data?** Yes, collects; does not share for advertising.
- **Is all data encrypted in transit?** Yes.
- **Can users request data deletion?** Yes, and users can delete their account in-app
  (Account > Legal > Delete account). Provide the privacy policy URL.
- **Data types collected** (purpose: App functionality / Account management; not for ads):
  - Personal info: **Name**, **Email address**, **Phone number**.
  - Financial info: **Other financial info** (rent figures recorded; no in-app payment processing).
  - App activity / Other: user-created property and tenancy records.
  - Device or other IDs: **Device ID** (push token).
- **Data shared:** with the payment provider only when the user initiates a rent collection, and
  with messaging providers to deliver codes / notifications. Not shared for advertising or analytics.

---

## 8. Screenshots and store assets

- **iOS** requires screenshots for 6.9" (iPhone 16 Pro Max, 1320 x 2868) and 6.5" (1242 x 2688).
- **Android** requires a feature graphic (1024 x 500) plus at least 2 phone screenshots.
- Suggested set (5): Decisions, Portfolio, Rent statement (Money), Documents & notices, Report issue.
- Capture from a TestFlight / device build showing the seeded demo portfolio (not an empty state).
- App icon is already in the bundle (`assets/icon.png`); the 1024 store icon is generated by the
  stores from it, or export at 1024 if asked.

---

## 9. Pre-submit checklist

- [ ] `eas init` run; real `projectId` and `updates.url` committed.
- [ ] Production API `https://api.kiataker.ng` live over TLS and reachable from mobile data.
- [ ] `push` channel control enabled in production so notifications actually send.
- [ ] `eas.json` submit block filled (Apple ID, ASC App ID, Team ID); `play-service-account.json` in place and git-ignored.
- [ ] Privacy policy hosted at the URL used in both consoles and in `store/listing.md`.
- [ ] App Privacy / Data safety forms completed as in sections 6–7.
- [ ] Screenshots uploaded for the required device sizes.
- [ ] Review notes + demo sign-in filled in (see `store/listing.md`).
- [ ] `pnpm verify` green on the commit you build from.

---

## 10. What only you can do (hard client dependencies)

These cannot be done from code and are the submit-button itself:

- Hold the Apple Developer and Google Play accounts and accept their agreements.
- Create the App Store Connect and Play app records.
- Provide / approve the APNs key and FCM (EAS prompts; you authorise).
- Host the privacy policy and support pages.
- Press submit and respond to any store review questions.
