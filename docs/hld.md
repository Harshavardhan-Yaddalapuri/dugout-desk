# High level design

## Problem and users

dugout-desk is a pre-game bullpen console for one club. The person using it, three hours before first pitch, needs to know who is available out of the bullpen and which of those pitchers should face the hitters coming up. Phase 0 does not draw that screen. It freezes the data contract the screen will read.

The project is an independent personal portfolio. It is not affiliated with MLB or any club.

## Requirements

Functional, for Phase 0:

- Read schedules, box scores, pitch-level play-by-play, and rosters from the MLB Stats API for the 2023 through 2025 seasons.
- Store a Postgres model of teams, people, games, appearances, roster stints, and pitches.
- Serve a read-only GraphQL API for health, data version, teams, one game, and games on a date.
- Default to committed fixtures so dev and tests do not call the network.

Non-functional:

- At most one live request per second to `statsapi.mlb.com`, measured between request starts. Overlapping `get()` calls share one queue, so two starts are still at least 1000 ms apart. Recon on 2026-12-09 observed a minimum start gap of 1000 ms across 10 requests.
- Backoff of 2 s, 4 s, 8 s, then 16 s, then give up.
- Committed fixtures are at most 20 KB. Raw responses stay in `.cache/mlb/`.
- A bullpen board p95 under 150 ms is a later target. Phase 0 does not serve that board.
- No secrets in the repo. No LLM key and no LLM SDK on the server.

The public site, when it exists, serves computed results (availability, workload, matchup estimates, trends) plus a short recent window. It does not serve a raw dump or an export endpoint. The full backfill stays local, and in the deploy database only as far as needed to compute those results.

## Architecture

```mermaid
flowchart LR
  mlb["MLB Stats API"]
  client["rate-limited cached client"]
  cache[".cache/mlb gitignored"]
  fixtures["fixtures committed trimmed or synthetic"]
  pg["Postgres"]
  repo["StatsRepository"]
  gql["GraphQL"]
  mlb --> client
  client --> cache
  fixtures --> repo
  pg --> repo
  repo --> gql
```

`DATA_MODE=fixtures` is the default. It reads `fixtures/` through `FixtureRepository` and does not construct an HTTP client. `DATA_MODE=postgres` reads the same types through `PostgresRepository` and a `pg` pool on `DATABASE_URL`.

## Decisions

| Decision | Choice | Rejected |
| --- | --- | --- |
| Source | MLB Stats API, seasons 2023-2025 | Retrosheet and Chadwick. Seasons before 2023. The 2023 pitch clock, shift ban, and bigger bases are why the window starts there. |
| Language | TypeScript for the API, the client, and the tests | The Python pipeline on `c1-data-api` |
| Database | Postgres through `pg` and `DATABASE_URL` | A host-specific SDK. Azure. Phase 0 has no deploy config. Later hosting is Vercel Hobby and Neon free Postgres. |
| Raw responses | Gitignored `.cache/mlb/` | Committing MLB JSON into this public repo |
| API shape | Read-only GraphQL over `StatsRepository` | Mutations. A Retrosheet-shaped query API. |
| Models | None | Any paid LLM SDK or key |

## Failure modes

The feed can be down, rate-limit, or time out. The client retries four times and then throws `MlbGiveUpError`. A later run with the same URL reads the cache and does not call the network. Tests never depend on the feed.

The feed can change shape. Parsers throw, or a trimmed field comes back null, instead of inventing a value. The fixture hash check throws `FixtureHashError` if a committed file changes without a manifest update.

## Trust

The repo, the CI config, the fixtures, and the images hold no secrets. The MLB API needs no key. The server has no LLM code path. `api/test/policy.test.ts` fails the build if the API manifest depends on an LLM SDK, if a committed fixture exceeds 20 KB, if `.cache/` or `data/raw/` is tracked, or if a tracked file contains a private key block or an AWS access key id.
