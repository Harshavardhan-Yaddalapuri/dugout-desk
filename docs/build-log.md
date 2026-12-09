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
