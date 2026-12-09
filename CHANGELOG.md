# Changelog

## 2026-12-09

Phase 0 (D01, D02, D03, D04) on branch `p0-foundations`. Tag `p0` points at the merge into `main`.

Commit shas on the branch:

- D01 `1c853d9`
- D02 `f3f5040`
- D03 `a88fb80`
- D04 `d57941b`

- D01. Rate-limited cached MLB client. Recon for the 2023 through 2025 window. Raw responses stay in `.cache/mlb/`. Trimmed evidence is under `fixtures/evidence/`.
- D02. pnpm workspace, strict TypeScript, Biome, Vitest, GitHub Actions, `pnpm verify`, and a check that a deliberate type error fails `tsc`.
- D03. Postgres schema for teams, people, games, appearances, roster stints, and pitches. Reversible migration. Read-only GraphQL. `StatsRepository` with fixture and Postgres adapters.
- D04. `pnpm fixtures:record` writes the gitignored cache. The loader checks SHA-256. `DATA_MODE=fixtures` does not call the network.
