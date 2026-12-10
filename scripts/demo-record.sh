#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

if [[ ! -f web/.next/BUILD_ID ]]; then
  pnpm --filter @dugout-desk/web build
fi

rm -rf web/demo-results
pnpm --filter @dugout-desk/web exec playwright test -c playwright.demo.ts
video="$(find web/demo-results -name '*.webm' | head -1)"
if [[ -z "$video" ]]; then
  echo "demo recording produced no webm" >&2
  exit 1
fi

mkdir -p docs
ffmpeg -y -i "$video" -vf "fps=8,scale=960:-1:flags=lanczos" -loop 0 docs/demo.gif
bytes="$(wc -c < docs/demo.gif | tr -d ' ')"
echo "demo gif bytes ${bytes}"
if [[ "$bytes" -gt 10485760 ]]; then
  echo "demo gif is over 10 MB" >&2
  exit 1
fi
