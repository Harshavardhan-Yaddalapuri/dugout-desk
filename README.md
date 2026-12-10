# dugout-desk

dugout-desk is a pre-game bullpen console for one club. Three hours before first pitch it should answer who is available out of the bullpen, and which of those pitchers should face the hitters coming up. Phase 0 is the data contract behind that question: the MLB Stats API, a Postgres model, recorded fixtures, and a read-only GraphQL API. Phase 2 adds the game-day header and the bullpen board.

It is an independent personal portfolio project. It is not affiliated with MLB or any club.

The data window is the 2023 through 2025 seasons. The 2023 rule changes (pitch clock, shift ban, bigger bases) are why it starts in 2023. Older seasons are a later backlog item.

## Quickstart

You need Node 22, pnpm 9, and Postgres 16 (Docker or local).

```bash
git clone https://github.com/Harshavardhan-Yaddalapuri/dugout-desk.git
cd dugout-desk
pnpm install
docker compose up -d postgres
pnpm verify
pnpm example
```

`pnpm verify` typechecks, lints, runs the unit and Postgres tests, checks fixture size, proves that a broken type fails `tsc`, and checks that codegen is clean. `scripts/verify-offline.sh` stops immediately if Postgres is not accepting connections at `DATABASE_URL`, and prints `docker compose up -d postgres`, or any local Postgres 16 with user and database dugout (for example apt).

`pnpm example` runs one GraphQL query against the synthetic fixture set. It does not call the network.

## Backfill and refresh

Start Postgres, apply the migrations, then load the committed ingest fixtures. These commands do not call the network unless you pass `--live`.

```bash
docker compose up -d postgres
export DATABASE_URL=postgresql://dugout:dugout@127.0.0.1:5432/dugout
pnpm migrate
pnpm backfill -- --from 2024-06-30 --to 2024-06-30
pnpm refresh -- --date 2024-06-30
pnpm integrity
pnpm db:size
```

`pnpm backfill` walks each date from `--from` through `--to`. A date whose schedule is not in `fixtures/ingest` or `.cache/mlb` is skipped unless you pass `--live`. `--live` fetches a missing schedule or boxscore through the rate-limited client. A missing live feed is never fetched. A date outside 2023-2025 is rejected.

`pnpm refresh` re-ingests the date you pass and the day before, when that day is inside the window. With no `--date`, it uses the latest schedule date in `fixtures/ingest`.

`.github/workflows/refresh.yml` runs `pnpm refresh:nightly` and does not pass `--live`. The job is skipped until the repository variable `DUGOUT_DEPLOYED` is `true`.

`results/backfill-manifest.json` holds the row counts for the fixture date. `results/db-size.json` holds the 2023-2025 size estimate.

```graphql
{
  health { status dataVersion }
  games(date: "2024-06-30") { gamePk doubleheaderFlag homeTeam { abbreviation } }
}
```

Postgres in Compose is `postgresql://dugout:dugout@127.0.0.1:5432/dugout`. The tests use that URL when `TEST_DATABASE_URL` is unset.

## Web

The Next.js app in `web/` reads the rules on the server. It does not call the network.

No Postgres is required. The default `DATA_MODE=fixtures` reads the same desk card that `pnpm seed:fixtures` loads.

```bash
pnpm --filter @dugout-desk/web dev
```

Open http://localhost:3000. The footer lists the availability cutoffs and the MLB notice. `/?date=2024-07-01` has no game, `2024-07-02` is a doubleheader, `2024-07-03` has a TBD club starter and a named opposing starter, and `2024-07-04` is postponed. `/board` is the 2024-06-18 bullpen card, with what changed since 2024-06-17 at the top. Each row includes a stuff line. The desk card has no pitch speeds, so the line reads "not enough outings". `pnpm constraints:load fixtures/constraints.json`, run from the repo root, upserts per-pitcher overrides. `pnpm seed:fixtures` loads that same file. The sample row is person 42, who is not on this card. An arm that is not Down has a cost link. `/cost?date=2024-06-18&gamePk=618&pitcher=1&pitches=35` projects the next three days. `/live?gamePk=77001&replay=1&step=0` replays a recorded half-inning. `/live?gamePk=618` says the game is not live. `/roster?date=2024-06-18` lists option and injured-list status. A missing fact says unknown. A numeric cell has a Report control. `/admin/reports` lists those notes when `ADMIN_TOKEN` is set and sent. `/how` states the formulas and the live cutoffs. `/scorecard` is the post-game rollup, computed from the data loaded, and `/scorecard/game/5001` is one final game. `bash scripts/check-quickstart.sh` builds if needed, starts that app, and curls `/board`.

With Postgres up, recompute the committed May replay:

```bash
pnpm seed:fixtures
pnpm scorecard -- --from 2024-05-01 --to 2024-05-02
```

Accuracy on that window is 0.667, n = 3. The same bytes are `results/scorecard-p3.json`.

`pnpm backtest` writes `results/backtest.json`. The season is synthetic, generated from seed 20231209. It is not real MLB results.

## Ops and privacy

`pnpm refresh:nightly` refreshes yesterday in Eastern Time from the cache. It does not pass `--live`. `/board` says the data may be stale after 36 hours, and names the last successful refresh when the newest run failed. `/ops` shows errors, latency, ingest, SLO status, and the usage funnel. It is 404 unless `ADMIN_TOKEN` matches `x-admin-token` or the `admin_token` cookie. `pnpm alerts:check` evaluates the same alerts.

The public write routes are `POST /api/report`, `POST /api/client-error`, and `POST /api/event`. They check origin and cap the body at 4096 bytes. They do not store an IP, a user agent, or a cookie. `note` and `message` are capped free text. A report note is at most 500 characters, with email addresses removed. A client error message is at most 200 characters, with email addresses removed and digits replaced. Events store an allowlisted name and props. `DNT: 1` or `Sec-GPC: 1` stores no event. There is no third-party analytics and no LLM call.

| | Log loss | Brier |
| --- | --- | --- |
| Shrunk hitter rate | 0.672767 | 0.239945 |
| League-mean baseline | 0.674849 | 0.240866 |

The log loss and Brier scores above are the 144 plate appearances `generateSeason` writes for 2025. The availability scorecard in the same file is `syntheticScorecard()`, a separate three-game toy. The dates are 2023-06-15, 2024-06-15, and 2025-06-15. Each date has one Down miss, one Down hit, and one Available arm. That toy is 0.500 on n = 6. It does not score the generated plate appearances.

`/matchup?date=2024-06-18&gamePk=618` is the reliever-by-hitter grid. A cell with no plate appearances against that hand says no data.

![Matchup grid for 2024-06-18](docs/img/matchup.png)

`/card?date=2024-06-18&gamePk=618` is the one-page recommendation. Down arms are left off. A low plate-appearance count is flagged.

![Recommendation card at letter size](docs/img/card-letter.png)

Postgres uses the same card after a seed:

```bash
pnpm seed:fixtures
DATA_MODE=postgres DATABASE_URL=postgresql://dugout:dugout@127.0.0.1:5432/dugout pnpm --filter @dugout-desk/web dev
```

## Deploy

The host is Vercel Hobby and a Neon free Postgres database. `LIVE_POLL` is unset. The 30 second ticker does not stay up on Vercel. A GitHub Actions cron runs `pnpm alerts:check` every 5 minutes once `DUGOUT_DEPLOYED` is `true`.

```bash
VERCEL_TOKEN=... NEON_API_KEY=... bash scripts/deploy/up.sh
VERCEL_TOKEN=... NEON_API_KEY=... bash scripts/deploy/down.sh
```

Optional: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `NEON_PROJECT_NAME`. The admin token is written to `.deploy/admin-token` and is not printed. Without the two tokens the scripts exit and change nothing. `pnpm deploy:local-rehearsal` drops and recreates a local database, seeds the fixture desk (8.8 MB, 9,239,575 bytes), and smokes the same routes.

## Where to read next

- `AGENTS.md` for the rules later tasks follow
- `docs/hld.md` for the shape of the system
- `docs/lld.md` for modules and the GraphQL contract
- `docs/schema.md` for the tables
- `docs/data-notes.md` for what the 2023 through 2025 feed actually returned
- `tasks/` for D01 through D34

## Adapter seam

Every read goes through `StatsRepository`. The default `DATA_MODE=fixtures` builds an in-memory repository from `fixtures/board.json` and `fixtures/gameday.json` with the same loader as `pnpm seed:fixtures`, so the board and the four header dates render with no database. `FIXTURES_DIR` still points `FixtureRepository` at `fixtures/sample.json` after a SHA-256 check. `PostgresRepository` implements the same methods on Postgres through one shared `pg` pool and `DATABASE_URL`, with no host-specific SDK. The public site serves computed results plus a short recent window, not a raw export.

## MLB usage notice

Fetched from `https://gdx.mlb.com/components/copyright.txt` on 2026-12-09. The same text is `fixtures/evidence/copyright.txt` and the app footer.

![Bullpen board for 2024-06-18](docs/img/board.png)

At 390px the same card is a list. Print still uses the table.

![Bullpen board at 390px](docs/img/board-390.png)

```
The accounts, descriptions, data and presentation in the referring page (the "Materials") are proprietary content of MLB Advanced Media, L.P ("MLBAM").  
Only individual, non-commercial, non-bulk use of the Materials is permitted and any other use of the Materials is prohibited without prior written authorization from MLBAM.  
Authorized users of the Materials are prohibited from using the Materials in any commercial manner other than as expressly authorized by MLBAM.
```

## License

The code is MIT. See `LICENSE`.
