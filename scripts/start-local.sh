#!/usr/bin/env bash
# Bring up the whole Kiataker stack locally and leave it running:
#   • Landing + Admin (Next.js)  http://localhost:3000
#   • API (NestJS)               http://localhost:4000
#   • Mobile app (Expo Web)      http://localhost:8081
# Safe to re-run: each service is only started if it isn't already up.
# Run:  bash scripts/start-local.sh      (or double-click Kiataker.command)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LOGDIR="$ROOT/.local-logs"
mkdir -p "$LOGDIR"

up() { curl -s -o /dev/null --max-time 3 "$1"; }
wait_up() { # $1=url $2=label $3=tries
  for _ in $(seq 1 "${3:-40}"); do up "$1" && { echo "✓ $2 up"; return 0; }; sleep 2; done
  echo "✗ $2 did not come up — see $LOGDIR"; return 1
}

echo "▶ Starting Kiataker locally…"

# 1) API :4000 (built once; run with the local env file — its dev script doesn't load env)
if up http://localhost:4000/v1/health; then
  echo "✓ API already running (:4000)"
else
  echo "… building + starting API (:4000)"
  pnpm --filter @kiataker/api build >"$LOGDIR/api-build.log" 2>&1 || { echo "✗ API build failed — see $LOGDIR/api-build.log"; exit 1; }
  nohup node --env-file=.env.local --enable-source-maps apps/api/dist/main.js >"$LOGDIR/api.log" 2>&1 &
  wait_up http://localhost:4000/v1/health "API (:4000)"
fi

# 2) Landing + Admin :3000 (Next.js)
if up http://localhost:3000; then
  echo "✓ Web (landing + admin) already running (:3000)"
else
  echo "… starting Web (:3000)"
  nohup pnpm --filter @kiataker/web dev >"$LOGDIR/web.log" 2>&1 &
  wait_up http://localhost:3000 "Web (:3000)" 60
fi

# 3) Mobile app on Expo Web :8081
if up http://localhost:8081; then
  echo "✓ Mobile app (Expo Web) already running (:8081)"
else
  echo "… starting Mobile app on Expo Web (:8081)"
  ( cd apps/mobile && EXPO_PUBLIC_API_BASE_URL=http://localhost:4000 NODE_OPTIONS=--max-old-space-size=4096 \
      nohup npx expo start --web >"$LOGDIR/expo.log" 2>&1 & )
  wait_up http://localhost:8081 "Mobile app (:8081)" 75
fi

echo ""
echo "────────────────────────────────────────────"
echo "  Landing + Admin : http://localhost:3000"
echo "  API             : http://localhost:4000/v1/health"
echo "  Mobile app      : http://localhost:8081/sign-in"
echo "────────────────────────────────────────────"
echo "Demo login (3 properties): +2348030000002   |  onboarding: +2348030000001"
echo "Logs: $LOGDIR   •   Stop everything:  bash scripts/stop-local.sh"
