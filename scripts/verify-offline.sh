#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export DATABASE_URL="${DATABASE_URL:-postgresql://dugout:dugout@127.0.0.1:5432/dugout}"
node scripts/require-postgres.mjs
pnpm --filter @dugout-desk/web exec playwright install chromium
export NODE_OPTIONS="--require ${ROOT}/scripts/block-egress.cjs${NODE_OPTIONS:+ ${NODE_OPTIONS}}"
pnpm verify
