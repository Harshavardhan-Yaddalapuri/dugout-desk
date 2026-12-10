#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

if [[ -z "${VERCEL_TOKEN:-}" || -z "${NEON_API_KEY:-}" ]]; then
  echo "up.sh needs VERCEL_TOKEN and NEON_API_KEY in the environment. Nothing was changed." >&2
  exit 1
fi

mkdir -p .deploy
chmod 700 .deploy
db_file=".deploy/database-url"
token_file=".deploy/admin-token"
chmod 600 "$db_file" 2>/dev/null || true
if [[ ! -s "$token_file" ]]; then
  openssl rand -hex 32 > "$token_file"
  chmod 600 "$token_file"
fi

node scripts/deploy/host.mjs neon-up "$db_file" >/tmp/dugout-neon-id
database_url="$(cat "$db_file")"
export DATABASE_URL="$database_url"
pnpm migrate
pnpm seed:fixtures

origin="https://dugout-desk.vercel.app"
node scripts/deploy/host.mjs vercel-up "$db_file" "$token_file" "$origin" >/tmp/dugout-vercel-id

deploy_log="$(mktemp)"
npx --yes vercel@50.1.3 deploy --prod --yes --token "$VERCEL_TOKEN" >"$deploy_log"
url="$(grep -oE 'https://[^ ]+' "$deploy_log" | tail -1 || true)"
rm -f "$deploy_log"
if [[ -z "$url" ]]; then
  echo "deploy finished without a URL" >&2
  exit 1
fi
echo "$url"

smoke() {
  local path="$1"
  local want="$2"
  shift 2
  local got
  got="$(curl -sS -o /tmp/dugout-smoke-body -w "%{http_code}" "$@" "$url$path")"
  if [[ "$got" != "$want" ]]; then
    echo "smoke $path returned $got, wanted $want" >&2
    exit 1
  fi
}

smoke /board 200
smoke /how 200
smoke "/matchup?date=2024-06-18&gamePk=618" 200
smoke /ops 404
smoke /ops 200 -H "x-admin-token: $(cat "$token_file")"
echo "smoke ok"
echo "admin token file: $root/$token_file"
