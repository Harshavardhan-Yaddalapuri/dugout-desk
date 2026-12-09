# AGENTS.md

1. **`main` is always deployable.** Every task ends with `pnpm verify` green.
2. **One task, one branch, one PR.** No task touches another task's unmerged internals.
3. **Contracts before implementations.** Schema, GraphQL SDL, and types are frozen in a dedicated task. Implementation tasks code against generated types and never edit them.
4. **No test may touch the network.** Recorded fixtures only. A test that needs the live API is rewritten, not skipped.
5. **Every number in the UI traces to a stored record.** If a value cannot be traced, the task is not done.
6. **Never widen scope to make a test pass.** If a fixture is missing, record it in a dedicated fixture task.
7. **No secrets, ever, in the client bundle.** There is a CI check for this.

Phase 0 (D01-D04) landed on one branch, `p0-foundations`, with one pull request, by Builder's instruction. Each task is its own commit so the diffs stay separable. Later tasks go back to one branch and one PR each.

## Data source

This is a personal portfolio project. It is not a commercial use of MLB data. Hosting stays on free tiers.

The source is the MLB Stats API at `statsapi.mlb.com`. There is no Retrosheet feed and no Chadwick register.

The product window is the 2023 through 2025 seasons. The 2023 rule changes (pitch clock, shift ban, bigger bases) are why the window starts in 2023. Older seasons are a later optional backlog item. Do not add them in passing.

Live access, when a task is allowed to use it, is polite: at most one request per second to `statsapi.mlb.com`, from a single serialized client, with at least 1000 ms between live requests. Back off on 429, 5xx, and timeouts at 2 s, 4 s, 8 s, and 16 s, then give up and record the failure. Send a User-Agent that names this repo. Cache responses on disk, keyed by request URL, so a repeated request does not hit the network.

Raw MLB responses stay in `.cache/mlb/` (gitignored). They are not committed. Committed files under `fixtures/` are small trimmed excerpts or synthetic records, and a check fails the build if any of them is over 20 KB or if a raw-cache path is tracked.

Tests run fully offline from the committed fixtures. No test touches the network.

## No paid model calls

The public site never calls a paid LLM with a personal API key. The server holds no LLM key and has no LLM code path. Do not add an LLM SDK.

## What the public site serves

The public site serves computed results (availability, workload, matchup estimates, trends) plus a short recent window. It does not serve a raw data dump or an export endpoint. The full backfill lives locally, and in the deploy database only as far as needed to compute those results.

## Adapter seam

All reads go through `StatsRepository`. `FixtureRepository` is the default (`DATA_MODE=fixtures`). `PostgresRepository` reads the same types from Postgres via `DATABASE_URL`. A later warehouse adapter would implement the same interface. See `docs/lld.md`.
