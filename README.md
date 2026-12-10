# dugout-desk

A pre-game bullpen card for one club. It answers who is available, and which of those pitchers should face the hitters coming up.

This is a personal portfolio project. It is not affiliated with MLB or any club. The data window is the 2023 through 2025 seasons, because of the 2023 pitch clock, shift ban, and bigger bases. Older seasons are a later backlog item.

## Quickstart

You need Node 22, pnpm 9, and Postgres 16 (Docker or local).

Fixture mode, the quickstart below, does not need Postgres. For Postgres, `docker compose up -d postgres` or any local Postgres 16 with user and database dugout.

```bash
git clone https://github.com/Harshavardhan-Yaddalapuri/dugout-desk.git
cd dugout-desk
pnpm install
bash scripts/check-quickstart.sh
```

The script builds the Next app if needed, starts it with `DATA_MODE=fixtures`, and checks that `/board` names the 2024-06-18 card. Open http://127.0.0.1:3010/board. `/how` states the formulas. `/matchup?date=2024-06-18&gamePk=618` is the reliever-by-hitter grid.

## Backtest

`pnpm backtest` writes `results/backtest.json`. The season is synthetic, from seed 20231209. It is not real MLB results.

On the 144 generated plate appearances for 2025, the shrunk hitter rate has log loss 0.672767 and Brier 0.239945. The league-mean baseline has log loss 0.674849 and Brier 0.240866.

`syntheticScorecard()` in the same file is a separate three-game toy: 2023-06-15, 2024-06-15, and 2025-06-15. Each date has one Down miss, one Down hit, and one Available arm. That toy is 0.500 on n = 6. It does not score the generated plate appearances.

The May fixture replay, `pnpm scorecard -- --from 2024-05-01 --to 2024-05-02` after a seed, is accuracy 0.667 on n = 3. Those bytes are `results/scorecard-p3.json`.

## Known limits

- The committed desk is a small fixture, not the full 2023-2025 season. The demo database after `pnpm seed:fixtures` is about 9 MB (varies by run; last measured 9239575 bytes).
- `LIVE_POLL` is unset. Tests, CI, and the deploy config do not turn it on.
- The visitor rate limit and the report caps are per process. On Vercel each isolate has its own counters.
- The 30 second ops ticker does not stay up on Vercel. `.github/workflows/alerts.yml` runs `pnpm alerts:check` every 5 minutes once `DUGOUT_DEPLOYED` is `true`.
- The Postgres pool allows 3 connections per process.
- There is no account system and no LLM call.

## Data

The source is the MLB Stats API at `statsapi.mlb.com`. Fetches are at most one per second, and a cached URL is not fetched again. Raw responses stay in `.cache/mlb/` and are not committed. Committed fixtures are small excerpts or synthetic rows, each under 20 KB.

The public site serves computed results and a short recent window. It does not offer a raw dump or an export.

`pnpm backfill` walks each date from `--from` through `--to`. A date whose schedule is not in `fixtures/ingest` or `.cache/mlb` is skipped unless you pass `--live`. A missing live feed is never fetched. A date outside 2023-2025 is rejected.

Fetched from `https://gdx.mlb.com/components/copyright.txt` on 2026-12-09. The same text is `fixtures/evidence/copyright.txt` and the app footer.

```
The accounts, descriptions, data and presentation in the referring page (the "Materials") are proprietary content of MLB Advanced Media, L.P ("MLBAM").  
Only individual, non-commercial, non-bulk use of the Materials is permitted and any other use of the Materials is prohibited without prior written authorization from MLBAM.  
Authorized users of the Materials are prohibited from using the Materials in any commercial manner other than as expressly authorized by MLBAM.
```

## Adapter seam

Every read goes through `StatsRepository`. `DATA_MODE=fixtures` (the default) builds that repository from `fixtures/board.json` and `fixtures/gameday.json`. `PostgresRepository` implements the same methods against Postgres using `DATABASE_URL` and one `pg` pool. A later warehouse would implement the same interface. No host SDK sits behind it.

## Deploy

The host is Vercel Hobby and Neon free Postgres. You need `VERCEL_TOKEN` and `NEON_API_KEY`. Optional: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `NEON_PROJECT_NAME`.

```bash
VERCEL_TOKEN=... NEON_API_KEY=... bash scripts/deploy/up.sh
VERCEL_TOKEN=... NEON_API_KEY=... bash scripts/deploy/down.sh
```

`up.sh` creates or reuses the database, migrates, seeds, sets `DATABASE_URL`, `ADMIN_TOKEN`, `DATA_MODE=postgres`, and `SITE_ORIGIN`, and does not set `LIVE_POLL`. The admin token is written to `.deploy/admin-token` and is not printed. Without the two tokens the scripts exit and change nothing.

`pnpm deploy:local-rehearsal` does the same drop, create, migrate, seed, and smoke against a local database, with no cloud tokens.

## Ops and privacy

`pnpm refresh:nightly` refreshes yesterday in Eastern Time from the cache. It does not pass `--live`. `/board` says the data may be stale after 36 hours. `/ops` is 404 unless `ADMIN_TOKEN` matches `x-admin-token` or the `admin_token` cookie. It shows errors, latency, ingest, SLO status, and the usage funnel.

`POST /api/report`, `POST /api/client-error`, and `POST /api/event` check origin and cap the body at 4096 bytes. They do not store an IP, a user agent, or a cookie. `note` and `message` are capped free text. A report note is at most 500 characters, with email addresses removed. A client error message is at most 200 characters, with email addresses removed and digits replaced. Events store an allowlisted name and props. `DNT: 1` or `Sec-GPC: 1` stores no event.

Middleware allows 10000 requests per visitor per minute in each process (`DUGOUT_RATE_LIMIT`). The key is the platform client IP and is not written down.

## Walkthrough

![A short walk through the board, how, and matchup pages](docs/demo.gif)

Record it again with `pnpm demo:record`.

## Where to read next

- [docs/hld.md](docs/hld.md) for the shape of the system
- [docs/lld.md](docs/lld.md) for modules and the GraphQL contract
- [docs/schema.md](docs/schema.md) for the tables
- [docs/threat-model.md](docs/threat-model.md) for what is mitigated
- [AGENTS.md](AGENTS.md) for the rules later tasks follow
- [tasks/](tasks/) for D01 through D34

## License

The code is MIT. See `LICENSE`.
