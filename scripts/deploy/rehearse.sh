#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

base="${DATABASE_URL:-postgresql://dugout:dugout@127.0.0.1:5432/dugout}"
export ADMIN_URL="${base%/*}/postgres"
export DATABASE_URL="${base%/*}/dugout_rehearse"
unset LIVE_POLL
unset DUGOUT_TEST_ROUTES

pnpm --filter @dugout-desk/api exec node --input-type=module -e '
import pg from "pg";
const admin = new pg.Client({ connectionString: process.env.ADMIN_URL });
await admin.connect();
await admin.query(
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
  ["dugout_rehearse"],
);
await admin.query("DROP DATABASE IF EXISTS dugout_rehearse");
await admin.query("CREATE DATABASE dugout_rehearse");
await admin.end();
'

pnpm migrate
pnpm seed:fixtures

bytes="$(pnpm --filter @dugout-desk/api exec node --input-type=module -e '
import pg from "pg";
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const result = await client.query("SELECT pg_database_size(current_database())::bigint AS bytes");
await client.end();
process.stdout.write(String(result.rows[0].bytes));
')"
echo "demo_seed_bytes ${bytes}"

if [[ ! -f web/.next/BUILD_ID ]]; then
  pnpm --filter @dugout-desk/web build
fi

token="${REHEARSE_ADMIN_TOKEN:-rehearse-admin}"
port="${REHEARSE_PORT:-3025}"
export DATA_MODE=postgres
export ADMIN_TOKEN="$token"
pnpm --filter @dugout-desk/web exec next start --hostname 127.0.0.1 --port "$port" >/tmp/dugout-rehearse.log 2>&1 &
pid=$!
cleanup() {
  kill "$pid" >/dev/null 2>&1 || true
  wait "$pid" >/dev/null 2>&1 || true
  pnpm --filter @dugout-desk/api exec node --input-type=module -e '
import pg from "pg";
const admin = new pg.Client({ connectionString: process.env.ADMIN_URL });
await admin.connect();
await admin.query(
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
  ["dugout_rehearse"],
);
await admin.query("DROP DATABASE IF EXISTS dugout_rehearse");
await admin.end();
' >/dev/null
}
trap cleanup EXIT

ready=""
for _ in $(seq 1 50); do
  if curl -sf -o /dev/null "http://127.0.0.1:${port}/board"; then
    ready=1
    break
  fi
  sleep 0.2
done
if [[ -z "$ready" ]]; then
  echo "rehearsal /board did not answer" >&2
  cat /tmp/dugout-rehearse.log >&2 || true
  exit 1
fi

fetch() {
  local dest="$1"
  shift
  curl -sS -o "$dest" -w "%{http_code}" "$@"
}

board="$(fetch /tmp/dugout-rehearse-board "http://127.0.0.1:${port}/board")"
how="$(fetch /tmp/dugout-rehearse-how "http://127.0.0.1:${port}/how")"
matchup="$(fetch /tmp/dugout-rehearse-matchup "http://127.0.0.1:${port}/matchup?date=2024-06-18&gamePk=618")"
ops_closed="$(fetch /tmp/dugout-rehearse-ops "http://127.0.0.1:${port}/ops")"
ops_open="$(fetch /tmp/dugout-rehearse-ops-open -H "x-admin-token: ${token}" "http://127.0.0.1:${port}/ops")"

if [[ "$board" != "200" || "$how" != "200" || "$matchup" != "200" || "$ops_closed" != "404" || "$ops_open" != "200" ]]; then
  echo "rehearsal smoke board=$board how=$how matchup=$matchup ops=$ops_closed ops_token=$ops_open" >&2
  exit 1
fi
node "$root/scripts/deploy/board-smoke.mjs" /tmp/dugout-rehearse-board
grep -q "How this is computed" /tmp/dugout-rehearse-how
grep -q "Down" /tmp/dugout-rehearse-matchup
grep -q "Ops" /tmp/dugout-rehearse-ops-open
echo "rehearsal smoke ok"
