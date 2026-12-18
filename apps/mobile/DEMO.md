# Kiataker mobile — client demo guide

A live, clickable walkthrough of the landlord app, running against the local API
with seed data (no real accounts, no real money — all adapters are in dev/fake
mode).

Two ways to run it:

- **Expo Web (recommended here, no install)** — the real app in Chrome on your
  Mac. Nothing to download; works on this machine today. Use this for the client.
- **iOS Simulator** — needs Xcode (~40 GB installed), which does not currently fit
  on this Mac. Kept below for a future machine.

---

## Run the demo on Expo Web (no install)

From the project root:

```bash
bash scripts/demo-web.sh
```

This starts the API on :4000 (if needed) and the Expo web server, then prints a
URL — open it in **Chrome** (http://localhost:8081). First load compiles the
bundle, so give it a minute on this Intel Mac. Reload the browser tab to reset.

For a phone-shaped frame while screen-sharing, open Chrome DevTools (⌥⌘I) →
the device-toolbar icon (⌘⇧M) → pick "iPhone 12 Pro". Everything below (logins,
walkthrough) is identical.

Web caveat: a couple of native-only touches (haptics, push) don't apply in a
browser; the screens, data, navigation and theme switch all work.

---

## One-time setup for the iOS Simulator (future machine — needs ~40 GB free)

The iOS Simulator ships **inside Xcode**, which isn't installed yet. You install it
(it needs your Apple ID and password); everything else is already wired.

1. **Install Xcode** from the Mac App Store:
   <https://apps.apple.com/app/xcode/id497799835> → *Get* / *Install* (~12 GB).

2. After it finishes, point the tools at it and accept the license (your password):
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```
   ```bash
   sudo xcodebuild -license accept
   ```

3. Make sure an iPhone simulator runtime is present (Xcode usually installs one):
   ```bash
   xcrun simctl list devices available | grep iPhone
   ```
   If that lists nothing, open Xcode → Settings → Components (or Platforms) and get
   an iOS runtime, or run `xcodebuild -downloadPlatform iOS`.

That's the whole install. You never need to touch Xcode again for the demo.

---

## Running the demo

From the project root:

```bash
bash scripts/demo-mobile.sh
```

This starts the API on :4000 (if it isn't already) and opens the app in the iOS
Simulator. In the Expo terminal, `i` reopens iOS, `r` reloads, `?` lists all keys.

If a login ever fails with "code didn't work", the seed data may be missing — run
`pnpm db:seed` once, then retry.

---

## Demo logins (seeded)

| Account | Number | What it shows |
|---|---|---|
| **Babatunde Alao** | `+2348030000002` | A full portfolio — **3 properties**, tenancies, statement, documents. Use this for the main tour. |
| Adaeze Okafor | `+2348030000001` | A brand-new landlord — clean onboarding / empty states. |

The app uses WhatsApp OTP. With the dev/fake adapter the verify screen **prefills
the 6-digit code** (and shows it as "Dev mode code"), so you never wait for a text.

---

## Suggested walkthrough (step by step)

1. **Sign in** — the WhatsApp tab is selected; type `+2348030000002`, tap
   **Send my code**. (Point out the "we never ask for your password or card
   details" note — trust/safety.)
2. **Enter code** — the code is prefilled; tap **Verify and continue**. (Mention
   the real app sends this over WhatsApp.)
3. **Decisions (Home)** — the landlord's action queue: *Act now / Upcoming /
   Waiting*. This is the "what needs me today" surface.
4. **Portfolio** tab — the 3 properties with status chips; open one to show the
   **timeline**, tenancies, and property detail.
5. **Money** tab — the rent statement: charged / collected / fees / net, per
   charge. Note **"Collect rent" opens a secure hosted checkout** — the app never
   touches card data (BP-07).
6. **Documents** tab — sealed documents and notices, with truthful delivery status.
7. **Report an issue** — show the maintenance capture. Mention it works **offline**:
   captured without signal, it queues and syncs automatically on reconnect (no
   duplicates).
8. **Account (Me)** tab — profile, the landlord tier, and the **light/dark theme
   switch** — flip it live to show both themes. Tap the profile row for the account
   detail screen.
9. Finish on **Sign out** to return to the branded sign-in screen.

Tip: toggle the Simulator's appearance (Features → Toggle Appearance, or the theme
switch in-app) to show the client the dark and light treatments.

---

## Safety notes

- Everything runs locally on your Mac: the API is `localhost:4000` with fake
  payment/WhatsApp/AI adapters and seed data. No external calls, no real money,
  no real customer data.
- Nothing is published or shared by running the demo.
- Xcode is Apple's official tool; the only privileged steps are the two `sudo`
  lines above, which just select Xcode and accept its licence.
