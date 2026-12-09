#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
if [[ ! -f web/.next/BUILD_ID ]]; then
  pnpm --filter @dugout-desk/web build
fi
export DATA_MODE=fixtures
unset DATABASE_URL
unset NODE_OPTIONS
port="${QUICKSTART_PORT:-3010}"
pnpm --filter @dugout-desk/web exec next start --hostname 127.0.0.1 --port "$port" &
pid=$!
cleanup() {
  kill "$pid" >/dev/null 2>&1 || true
  wait "$pid" >/dev/null 2>&1 || true
}
trap cleanup EXIT
ready=""
for _ in $(seq 1 50); do
  if curl -sf -o /tmp/dugout-quickstart-board.html "http://127.0.0.1:${port}/board"; then
    ready=1
    break
  fi
  sleep 0.2
done
if [[ -z "$ready" ]]; then
  echo "quickstart /board did not answer" >&2
  exit 1
fi
grep -q "Bullpen" /tmp/dugout-quickstart-board.html
grep -q "2024-06-18" /tmp/dugout-quickstart-board.html
grep -q "Ace" /tmp/dugout-quickstart-board.html
grep -q "Bea" /tmp/dugout-quickstart-board.html
echo "quickstart /board ok"
