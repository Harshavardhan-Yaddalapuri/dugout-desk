#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
pnpm --filter @dugout-desk/web exec playwright install chromium
export NODE_OPTIONS="--require ${ROOT}/scripts/block-egress.cjs${NODE_OPTIONS:+ ${NODE_OPTIONS}}"
pnpm verify
