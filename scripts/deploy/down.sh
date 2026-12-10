#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

if [[ -z "${VERCEL_TOKEN:-}" || -z "${NEON_API_KEY:-}" ]]; then
  echo "down.sh needs VERCEL_TOKEN and NEON_API_KEY in the environment. Nothing was changed." >&2
  exit 1
fi

node scripts/deploy/host.mjs vercel-down
node scripts/deploy/host.mjs neon-down
rm -f .deploy/database-url
echo "down ok"
