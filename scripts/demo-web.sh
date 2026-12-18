#!/usr/bin/env bash
# One-command launcher for the Kiataker mobile demo on Expo Web (no Xcode needed).
#  - ensures the API is running on :4000 (local, fake adapters, seed data)
#  - starts the Expo web server; open http://localhost:8081 in Chrome
# Run from anywhere:  bash scripts/demo-web.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "▶ Kiataker mobile demo (Expo Web)"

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

# 2) Expo web. The app reads the API base from this env var. Extra heap for the
#    large web bundle on lower-memory / Intel machines.
cd apps/mobile
export EXPO_PUBLIC_API_BASE_URL="http://localhost:4000"
export NODE_OPTIONS="--max-old-space-size=4096"
echo "… starting Expo web — then open http://localhost:8081 in Chrome"
echo "   Demo login (3 properties): +2348030000002   |  onboarding/empty: +2348030000001"
exec npx expo start --web
