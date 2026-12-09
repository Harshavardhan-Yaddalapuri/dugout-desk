# Build log

## 2026-12-09, Phase 0

Branch `p0-foundations` from `main` at `fcd552d`.

Context7's documentation lookup returned a monthly quota error before any library query. Library use follows the c1 code that was read (`graphql` 17, Yoga, Pothos, Drizzle, `pg`, Vitest) and the versions pnpm installed. That lookup was not rechecked.

`c1-data-api` at `540c67e` was read and not merged. Kept, adapted: rate math, split filters, GraphQL guards, the Yoga and Pothos server shape, `/healthz`, the LLM-manifest test, Postgres 16 in Compose and CI, and the `pg` pool. Dropped: the Python pipeline, Chadwick, Retrosheet fixtures, and the Retrosheet tables (`event`, `run_expectancy`, `season`, `park`, `ingest_run`, `source_commit`).

Owner overrides applied before any raw body was committed. The window is 2023 through 2025. Raw MLB JSON is only under `.cache/mlb/`.

Recon, second live pass, 10 requests, all HTTP 200, minimum start gap 1000 ms. Log: `fixtures/recon-log.txt`. The first pass had already filled the cache. Its completion timestamps were closer than 1000 ms because the limiter spaces starts, not completions. The client now logs both, and the second pass confirms the start gap.

`pnpm prove:broken-type` on 2026-12-09 printed:

```
broken.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.
```

The script then exited 0. The temp file was deleted.

`pnpm verify` passed: 9 files, 37 tests, 0 failed. `unshare -rn` on the suite without the Postgres file passed 8 files, 32 tests. `scripts/verify-offline.sh` loaded `scripts/block-egress.cjs` and `pnpm verify` passed again, 37 tests, with localhost Postgres still reachable and other hosts blocked.

## 2026-12-09, Phase 1

Branch `p1-data-spine` from `main` at `a78fc00` (tag `p0.2`).

The pstack and Matt Pocock skill libraries installed under `.agents/`. That directory was already in `.gitignore`. `poteto-agent` is not a subagent type in this session, so the implementation stayed in this process. The ticket quiz in `to-tickets` was not asked. The brief already fixed the order as D05, D06, D07, D08.

P0 carry-over was fixed before D05, with tests that failed first. A shared content hash was deleted when a second URL's manifest write failed. Rollback now re-reads the published manifest. A missing body is `CacheCorruptError` scope `entry`, so `MlbClient.get` refetches it. `?season=2024&season=2022` is rejected. `dns.promises.Resolver`, `dns.reverse`, and `dns.lookupService` are blocked. Orphan files under `bodies/` do not survive a `put`. The deliberate `TS2322` line from `prove:broken-type` is prefixed so the GitHub annotation matcher does not see `error TS`.

D05 stores pitches from the live feed when that body is cached or committed. It does not live-fetch every game. D06 adds `status_code` and `status_description` in `0002` and does not edit `0001`. D07's overlap check is per person and roster type. D08's refresh workflow has no `schedule` trigger and does not pass `--live`.

Live requests this run, all HTTP 200, starts at least 1000 ms apart. The log is `results/live-requests.json`. Count: 11, under the cap of 60.

| URL | bytes |
| --- | --- |
| season 2023 schedule | 3,246,455 |
| season 2024 schedule | 3,238,226 |
| season 2025 schedule | 3,228,414 |
| boxscore 778443 | 177,547 |
| feed 778443 | 980,767 |
| boxscore 778563 | 182,752 |
| feed 778563 | 817,859 |
| boxscore 778564 | 187,170 |
| feed 778564 | 848,937 |
| boxscore 778557 | 169,545 |
| feed 778557 | 835,250 |

Schedule counts, zero games skipped by the parser: 2023 has 2,476, 2024 has 2,469, 2025 has 2,464. Total 7,409. That matches the 2025 flag sum in `docs/data-notes.md` (2,403 + 49 + 12).

Database size after each added game, `pg_total_relation_size` of every public table including indexes: 352,256, then 393,216, then 425,984, then 458,752. Steps: 40,960, 32,768, 32,768. Mean step 35,498.67 bytes. Estimate is the first total plus that mean times the other 7,408 games: 263,326,379 bytes, 24.5% of 1 GiB. Pitches are included (1,566 rows in the four games). Multiplying the one-game total by 7,409 was 243% of 1 GiB. That figure counts the first pages of empty tables once per game, so it is not the estimate.

Still open from Phase 0, left on purpose: `SEARCH_ROW_CAP` and `LEADERBOARD_ROW_CAP` have no query field yet. Network errors other than HTTP 408, 429, 5xx, and timeout are not retried, which is the backoff rule already in `AGENTS.md`.

## 2026-12-09, p1.1

The independent check of tag `p1` failed four majors. Branch `p1-fix-1` from `5a76856`. No request to `statsapi.mlb.com` in this pass. The cached schedules were read locally: all 7,409 games have `gameType` R.

`0003_ingest_runs` was already on `main`, so the new checks are `0004_integrity`, not a second `0003`. `0001` and `0002` were not edited. One game is 352,256 bytes, 0.0328% of 1 GB. The earlier "243%" sentence multiplied that page-heavy total by 7,409 and was wrong as a description of one game.

Context7 was not called. No new library was added.
