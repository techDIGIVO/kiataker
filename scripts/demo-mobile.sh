#!/usr/bin/env bash
# One-command launcher for the Kiataker mobile demo.
#  - ensures the API is running on :4000 (local, fake adapters, seed data)
#  - starts Expo and opens the app in the iOS Simulator (talks to the local API)
# Run from anywhere:  bash scripts/demo-mobile.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "▶ Kiataker mobile demo"

# 0) The iOS Simulator ships inside Xcode. Fail early with a clear hint if it is missing.
if ! xcrun simctl help >/dev/null 2>&1; then
  echo "✗ iOS Simulator not found — install Xcode first (see apps/mobile/DEMO.md), then:"
  echo "    sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
  echo "    sudo xcodebuild -license accept"
  exit 1
fi

# 1) API on :4000 (built once, run with the local env file; dev script does not load env)
if curl -s -o /dev/null --max-time 3 http://localhost:4000/v1/health; then
  echo "✓ API already running on :4000"
else
  echo "… building + starting API on :4000"
  pnpm --filter @kiataker/api build
  nohup node --env-file=.env.local --enable-source-maps apps/api/dist/main.js \
    > "$ROOT/.demo-api.log" 2>&1 &
  for _ in $(seq 1 40); do
    curl -s -o /dev/null --max-time 3 http://localhost:4000/v1/health && break
    sleep 1
  done
  if curl -s -o /dev/null --max-time 3 http://localhost:4000/v1/health; then
    echo "✓ API up (logs: $ROOT/.demo-api.log)"
  else
    echo "✗ API did not come up — check $ROOT/.demo-api.log"; exit 1
  fi
fi

# 2) Expo + iOS Simulator. The app reads the API base from this env var.
cd apps/mobile
export EXPO_PUBLIC_API_BASE_URL="http://localhost:4000"
echo "… opening the iOS Simulator. In the Expo terminal: i = open iOS, r = reload, ? = all keys"
echo "   Demo login (3 properties): +2348030000002   |  onboarding/empty: +2348030000001"
exec npx expo start --ios
