# Kiataker Mobile App — PRD v2.02 Gap Analysis & Production Breakdown

**For:** Scott (product owner) · **Prepared as:** senior-engineer scoping pass for store submission
**Date:** 10 December 2026
**Surface in scope:** `apps/mobile` (Expo / React Native landlord app) **and the specific API/contracts changes it depends on.**
**Sources:** Kiataker PRD v2.02 (9 Dec 2026); *Kiana Live Bot Gaps Developer Brief* (9 Dec 2026); *Kiana WhatsApp Assistant Brief*; Terms of Use **MT-2026-003**; Realty Mandate **RM-2026-002**.
**Decisions locked with you this session:** breakdown doc first (this document), then build → scope = **mobile + its API dependencies** → **full SI-APP auth** (password + Google + biometric + device management) → production API base URL **to be provided by you** (build dependency, not yet live).

> **Guiding constraint (yours):** *do not break what already works.* Everything marked ✅ below is working and must be regression-protected by the existing Jest + Maestro suites before and after each change.

---

## 0. How to read this

| Tag | Meaning |
|---|---|
| ✅ **Done** | Built and working to PRD intent today |
| 🟡 **Partial** | Exists but does not fully meet the v2.02 rule — needs update |
| ❌ **Missing** | Not built; required by v2.02 |
| 🔒 **Release-blocking** | PRD marks the acceptance test as release-blocking — no store build ships while it fails |
| 🟩 app / 🟦 API | Which side the work lands on |

The app is a **landlord surface on the same engine** as WhatsApp and the website chat (PRD WEB-10 / KO-ROL-01). So the Kiana gaps brief's landlord-facing rules (Action-Centre naming, decision wording, Terms acceptance, rent basis, copy lint) **apply to the app too**, and the channel-parity harness (GJ-15) checks it.

---

## 1. Executive summary

The app is in genuinely good shape on **structure, design system, offline capture, and the decisions taxonomy** — and, importantly, it is already **clean of the brief's banned terms** (it says "Decisions", not "Action Centre"; it already encodes ACT-04, "clears when the real event happens — never just a tap"). That protects us on three of the nine brief items for free.

The real work for a **production, store-grade** build falls in four buckets:

1. **Auth is below the PRD bar (SI-APP-01…08).** The app is OTP-only. The PRD requires password + Google sign-in, biometric unlock, refresh-token **rotation**, and a **devices list with remote sign-out (≤60s)**. You chose full SI-APP now. This is the largest single workstream. 🟦+🟩
2. ✅ **DONE (Stage B).** Terms of Use + Realty Mandate acceptance built to the ACC-S3 panel spec — `GET /account/agreements` (content + live version ids + acceptance state), idempotent `POST`, app panel (18+ tick, read-full non-gating, privacy summary, Not now / under-18, Accept pinned). Proven E2E + verified on web.
3. ✅ **DONE (Stage B).** Rent "not confirmed" basis (TEN-22) is represented end-to-end — `Tenancy.rentConfirmedAt`, statement + `/me/tenancies` carry `rentConfirmation`, outstanding/overdue suppressed until confirmed. Money + Portfolio render "not confirmed". Proven E2E + verified on web.
4. **Store-readiness:** production API URL, store metadata/privacy/permission copy, push credentials, and the APK/TestFlight pipeline (config already started in `eas.json`). 🟩 + client accounts.

Plus smaller compliance items: decision cards must actually **action** items (the "Review" button is currently inert), copy-registry/lint conformance for app strings, and the `decision_waiting` push alert (ACT-07).

**Recommended sequence:** Stage A (auth + security) → Stage B (acceptance screen + rent basis) → Stage C (decision actioning + push) → Stage D (copy lint + store packaging). Details in §7.

---

## 2. Auth & identity — SI-APP-01 … 08

PRD requirement series for app sign-in. Current app: **OTP only** (WhatsApp/email/phone), tokens in `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), single-flight 401→refresh→retry→sign-out.

| Rule | Requirement | Today | Status | Work |
|---|---|---|---|---|
| **SI-APP-01** | Email/phone identifier normalised identically everywhere | OTP target normalised client-side | 🟡 | Confirm app reuses the shared normaliser from `@kiataker/contracts`, not a local copy. 🟩 |
| **SI-APP-02** | Optional **password** sign-in, Argon2id, changeable in settings | ✅ **Done this pass** — API now hashes with **Argon2id** (`@node-rs/argon2`), verifies legacy scrypt and upgrades it on sign-in; `POST /account/password` to set/change; app "Use password instead" sign-in screen + Account → Password screen. Proven E2E (9 checks). | ✅ | — |
| **SI-APP-03** | **Google** sign-in; `email_verified === true` (boolean) only | Not present | ❌ | `expo-auth-session` Google flow; API must reject `"false"`/missing `email_verified`. New dep. 🟦+🟩 |
| **SI-APP-04** | Password recovery via Postmark, no dead end | ✅ **Done this pass** — `POST /auth/password/forgot` (no email enumeration) issues a single-use, hashed, 30-min `PasswordResetToken`; `POST /auth/password/reset` consumes it, sets the password and signs out all sessions. App "Forgot password?" → request + reset screens. **Postmark send is the one client dependency** (fake mode returns a dev token, like OTP); the `password.reset_requested` event is queued for real delivery. Proven E2E. | ✅* | * real email send needs Postmark creds |
| **SI-APP-05** | Per-account login backoff/lockout + out-of-band lockout notice | ✅ **Done this pass** — 5 failed sign-ins lock the account for 15 min (correct password then refused with a clear message); a success resets the counter; lock emits an `account.locked` event for the out-of-band notice. Proven E2E. | ✅ | — |
| **SI-APP-06** | `/auth/me` on each start; short-lived access + **rotating refresh** in secure storage | ✅ **Done this pass** — refresh now rotates the refresh token (unique `jti`), the app persists the new one; old token rejected (replay-blocked). Proven end-to-end. | ✅ | — |
| **SI-APP-07** | **Biometric unlock** (Face ID / fingerprint) after first sign-in | ✅ **Done this pass** — `expo-local-authentication` added; app-lock gate on launch + return-from-background; opt-in toggle in Account (confirmed with a live biometric check). Web-safe no-op. Runtime check needs a device/build. | ✅ | — |
| **SI-APP-08** | **Devices list** in settings + "Sign out this device"; revoked session dies ≤60s | ✅ **Done this pass** — per-request session enforcement (`sid`); `GET /me/sessions` + `DELETE /me/sessions/:id` with device labels; Account → **Devices** screen (current device marked, "Sign out" on others); sign-out revokes server-side + unregisters push. Revoked token rejected **immediately** — all proven end-to-end. | ✅ | — |

**Acceptance (PRD):** "ACC-01 to ACC-11, SI-WA-01 to 07, SI-WA-08 and SI-APP-01 to 08 pass."

---

## 3. Terms of Use & Realty Mandate acceptance — ACC-02, ACC-12, ACC-S3, LEG-02 🔒

**Today:** the app has a documents **list** (`documents.tsx`, "Agreements" tab) only. There is **no acceptance flow** — no gate after sign-in, no accept screen, and `POST /account/agreements` is not called. ❌

**Required (ACC-S3 panel spec — must be identical to the WhatsApp Flow and website chat):**
- One **panel over the content** (never a dropdown/accordion/expanding block) for the Terms of Use (**MT-2026-003**), each Realty Mandate (**RM-2026-002**), and letting acceptance.
- Panel holds only: short summary (Terms end with the privacy summary just above the tick), version line, "Read the full [document]" link (opens full text, in sections, with Back — recorded as evidence only, **never gates Accept**), the **"I confirm I am 18 or over."** tick, Not now / I'm under 18 links, and **Accept pinned at the bottom**.
- **Accept enabled by the tick alone** — never by scrolling or opening full text.
- **One tap = one acceptance** (double-tap safe; slow-network shows working state; confirmed in-app: "Accepted on [date]. Your copy is in Information.").
- Acceptance recorded with channel = the **app flow token**, version/hash from the token (not the client), session + IP.
- **Under-18 blocked** at acceptance (ACC-12).
- No link/secure-page fallback for Terms/Mandate; on failure, keep answers + open an Operations case.

**Acceptance (PRD ACC-02, 🔒):** on a 320px screen, in app + WhatsApp Flow + website chat, tick→Accept records once without scrolling, ×10; double-tap = one; slow-network = one; under-18 blocked. 🟦+🟩

**Note:** management attaches per PRD PROP-02/ACC-02 — property on record when **Terms** accepted; a tenancy is managed only when **its Realty Mandate** is accepted. The app's wording and gating must reflect this (ties to §6 copy).

---

## 4. Decisions ("Your decisions") — ACT-04, ACT-07, ACT-14, WA-05, LL-39

| Item | Requirement | Today | Status |
|---|---|---|---|
| Naming | Never show "Action Centre" to landlords; use "Decisions" / "1 thing needs your decision" / "Review"; "All your decisions" on secure page (LL-39) | Tab is **"Decisions"**; no "Action Centre" anywhere | ✅ |
| ACT-04 | Item clears only on a real event, never a tap | In-app note states exactly this; `acknowledge` never closes | ✅ |
| Taxonomy | Act Now / Upcoming / Waiting | Implemented | ✅ |
| **ACT-14 / WA-05** | Each item carries its own action buttons; higher-risk (Class C: signing, payee/bank, notice/pack approval, quote over limit, close-out, legal) opens an **authenticated secure page**, still surfaced in-list | **"Review" button is inert (`no onPress`)** — items can't be actioned in-app | 🟡→❌ (functional gap) |
| **ACT-07 / WA-10** | `decision_waiting` push/alert brings the landlord back; batched (≤ every 24h), Critical immediately, no tenant/amount/arrears in the alert; Review opens decisions | Push device registers; **no decision_waiting alert wiring surfaced** | 🟡 (mostly 🟦) |
| Copy | "1 thing needs your decision", "1 more needs your decision"; no "Needs your attention" | App hero says "N need you" / "All clear" / "Act now, before they escalate" | 🟡 (see §6) |

**Work:** wire decision actioning — button opens the record detail, or the secure page for Class C (reusing the hosted/secure-page pattern, like checkout); align hero copy to the registry; confirm `decision_waiting` template + batching server-side (ACT-07 🔒 test). 🟦+🟩

---

## 5. Money & rent basis — TEN-22, BP-07 🔒

**Today:** `money.tsx` renders outstanding/overdue directly from `/statements/me`; "Collect overdue rent · ₦…" button raises a hosted checkout (BP-07 ✅ — no in-app card capture). Portfolio shows an "Overdue" tile and per-property "n overdue".

**Required (TEN-22):** recording an existing tenancy asks **no** rent-payment question; one decision opens ("Has [tenant] paid rent for [period]?" — Paid in full / Part paid / Not paid). Until answered, rent shows **"Rent for the current period: not confirmed"** — **no overdue line, no outstanding figure**, counted by no reminder/digest. Only Part/Not paid records an outstanding amount; only then can the overdue-rent decision open (`rent.overdueReviewDays` 7).

**Gap:** the statement contract + money/portfolio UI have **no "not confirmed" state**; they assume a figure. 🟦 (statement endpoint returns a confirmation state) + 🟩 (Money + Portfolio render "not confirmed", suppress overdue/tiles until confirmed).

**Acceptance:** PRD tests 50 & 51; **GJ-31** (🔒).

---

## 6. Copy compliance — PRD section 39 (copy registry + lint) 🔒

The landing page and website chat must serve from the copy registry and pass the lint (banned terms, **no em dash**, approved landlord verbs, "tenancy management" not "property management", no "Action Centre"). As a landlord surface, **app strings must pass the same lint.**

- ✅ **Banned-term audit done** — no "Action Centre", "Talk to our team/someone", "customer care", "live chat", "can't approve", "Needs your attention", "property management", "mixed use" in app code.
- 🟡 **Not yet verified:** em-dash usage, approved-verb conformance, and whether app strings should be **sourced from `@kiataker/copy`** rather than hardcoded. Current strings are inline ("Decisions today", "Act now, before they escalate", "Collect overdue rent", quick-action labels).

**Work:** route landlord-facing app strings through the copy registry (or at minimum lint them in CI); align decision hero wording (§4). 🟩 (+ 🟦 if registry is the source of truth).

---

## 7. Records, documents, offline — what's solid

| Area | Rule | Status |
|---|---|---|
| Portfolio list + property detail | `/me/properties`, `/me/properties/:id` | ✅ built |
| Tenancies | `/me/tenancies` | ✅ built |
| Building-use wording | PROP-23 (homes/shops/offices/warehouses/houses-with-shops; **no "Mixed use"**, BLD-05 unused) | 🟡 verify the `use` label strings match the building list exactly |
| Tenant confirmation visible | TEN-04 (tenant confirms/disputes/corrects recorded terms) | 🟡 confirm the app surfaces tenancy confirmation status |
| Documents & notices | list + detail, sealed PDF, truthful delivery BP-16 | ✅ list built; 🟡 verify sealed-PDF open + truthful notice status |
| Offline capture | queue + idempotent sync (`/issues` idempotency key) | ✅ built + unit-tested |

---

## 8. Store-readiness / go-live

| Item | Status | Note |
|---|---|---|
| `app.json` (name, bundle `ng.kiataker.app`, icons, splash, light mode, plugins) | ✅ | Plus iOS **privacy manifest**, notification colour, encryption declaration, `runtimeVersion`, updates URL this session |
| `eas.json` profiles (dev/preview/production) | ✅ | preview `buildType: apk`; production store builds auto-increment |
| Production **API base URL** | ✅ baked / 🟩 confirm live | `https://api.kiataker.ng` set in `eas.json` production; confirm it is deployed + TLS before shipping |
| **In-app account deletion** (App Store 5.1.1(v) / NDPA) | ✅ | Account > Legal > Delete account; anonymises + revokes sessions; proven E2E (11/11) |
| Permissions / privacy copy | ✅ | Face ID string present; no camera/photo/location use; privacy manifest declares no tracking |
| Store metadata / privacy policy / data-safety | ✅ drafts | In `apps/mobile/store/` (`listing.md`, `privacy-policy.md`, `SUBMISSION.md`); client fills URLs + hosts policy |
| Copy lint over app strings (§39) | ✅ | Mobile em-dash + banned-term scan added to `packages/copy/lint.mjs`; app copy cleaned |
| Push credentials (APNs / FCM) | 🟩 client | EAS prompts during build; needs your Apple + Google accounts |
| APK (Android) / TestFlight (iOS) pipeline | 🟩 client | EAS cloud build; needs your Expo login (+ Apple Developer for TestFlight). Runbook in `store/SUBMISSION.md` |

---

## 9. Proposed build sequence (each stage ends green: types + lint + Jest + Maestro, verified before the next)

- **Stage A — Auth & security (SI-APP-01…08).** Refresh-token rotation; password sign-in + change; Google sign-in; password recovery; lockout surfacing; biometric unlock; devices list + remote sign-out; sign-out revokes server session + unregisters push. *(Largest; part API.)*
- ✅ **Stage B — Acceptance + rent basis (🔒) — DONE.** ACC-S3 acceptance panel (Terms MT-2026-003 + Mandate RM-2026-002), under-18 block, idempotent accept; TEN-22 "not confirmed" state end-to-end. Both release-blockers cleared, proven E2E and verified on web.
- **Stage C — Decision actioning + push.** Wire the Review button to record/secure-page (ACT-14); `decision_waiting` alert + batching (ACT-07); hero copy alignment.
- **Stage D — Copy lint + packaging.** App strings through the registry/lint; permissions & privacy copy; store metadata; prod API URL baked in; APK + TestFlight builds.

---

## 10. Dependencies on you (client actions I can't do from code)

1. **Production API URL** (Stage D blocker) — and whether the API is actually deployed/hosted yet.
2. **Expo account** (EAS builds), **Apple Developer** account + App Store Connect app (TestFlight/IPA), **Google Play** account (store APK/AAB).
3. **APNs / FCM** credentials for production push.
4. **Google OAuth** client IDs (iOS/Android/web) for SI-APP-03.
5. Approved **copy-registry** strings for any new app copy, and the approved **`decision_waiting`** WhatsApp template (Appendix I) — app-side depends on these being settled.

---

## 11. Risks / watch-items

- **Auth is the critical path** and the most security-sensitive (token rotation, session revoke, Google `email_verified`). Build it behind the existing zod-at-the-boundary + tests; add contract tests for the new endpoints.
- **ACC-02 and TEN-22 are release-blocking** — a store build that fails either should not ship.
- Several items are **API-gated**; the app work for them is only truly "done" once the matching API endpoints exist and the channel-parity harness (GJ-15) passes.
- Keep the demo path working (Expo Web, light mode, phone frame) throughout — it's your fallback.
