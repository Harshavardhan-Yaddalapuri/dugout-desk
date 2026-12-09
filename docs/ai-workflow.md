# AI workflow

This Phase 0 tree was drafted by an agent and checked by running the suite. Notes below are the places a generated claim was wrong, or a test caught it.

## Checked by running code

- The c1 GraphQL schema was Retrosheet-shaped. It was not reused as the contract. Guards, Yoga, and `/healthz` were. The new schema test lists `health`, `dataVersion`, `teams`, `game`, and `games`, and asserts there is no mutation type.
- `printSchema` inside Vitest threw "another module or realm" against the Pothos schema. The frozen-SDL test now runs `pnpm codegen` in a child process and compares the committed files. That is the path CI uses.
- A unique `(game_pk, person_id)` already serves appearance lookups by game. A second index on `game_pk` was removed before the migration test was pointed at `appearances_game_person_unique`.
- The first recon log stored completion times. Several gaps were under 1000 ms. The limiter was spacing starts. `MlbClient` now logs `startedAt`, and a cache-cold rerun measured a 1000 ms minimum. `api/test/mlb-client.test.ts` still asserts the fake clock sleeps 1000 ms between two live URLs.
- Schedule teams in an unhydrated response have `id` and `name`, not `abbreviation`. The first trimmed doubleheader file stored `abbreviation: null`. The parser now keeps `name`.

## Phase 1, checked by running code

- The shared-hash cache bug was reproduced before the fix. `put` of a second URL with the same bytes, after `chmod` of the cache directory to `0555`, made `get` of the first URL throw `missing cached body`. The test is `keeps a shared body when a new url fails before its manifest entry is published`.
- A one-game `pg_total_relation_size` times 7,409 games was 243% of 1 GB. The next three games added 40,960, then 32,768, then 32,768 bytes. The estimate uses that step, not the one-game total. Both numbers are in `docs/build-log.md`.
- `parseSchedule` requires `gameType`. All 7,409 regular-season games in the three cached schedules parsed. `skipped` is 0 in `results/season-game-counts.json`.
- Roster overlap across active and 40-man was not treated as a defect. The same player is on both lists on the same day. The check is one roster type.

## Not claimed

- Season-wide velocity coverage. One 2025 pitch had `startSpeed` 92.8. That is the whole measurement.
- An upcoming date inside 2023 through 2025. On 2026-12-09 that set is entirely in the past, so none was fetched.
- Context7 library docs. The quota error is in `docs/build-log.md`.
