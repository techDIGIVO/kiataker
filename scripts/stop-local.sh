#!/usr/bin/env bash
# Stop the local Kiataker stack (web :3000, API :4000, Expo :8081).
set -uo pipefail
for port in 3000 4000 8081; do
  pids="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "… stopping :$port (pids: $pids)"
    # shellcheck disable=SC2086
    kill $pids 2>/dev/null || true
  else
    echo "· :$port not running"
  fi
done
echo "✓ done"
