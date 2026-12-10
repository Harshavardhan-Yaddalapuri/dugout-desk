# High level design

## Problem and users

dugout-desk is a pre-game bullpen console for one club. The person using it, three hours before first pitch, needs to know who is available out of the bullpen and which of those pitchers should face the hitters coming up. Phase 2 draws the game-day header and the bullpen board on top of that contract.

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
- The bullpen board server p95 on the seeded fixture database is recorded in `results/perf-p2.json`. The budget is 150 ms.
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

`DATA_MODE=fixtures` is the default. With no `FIXTURES_DIR` it builds an in-memory repository from the same `fixtures/board.json` and `fixtures/gameday.json` loader as `pnpm seed:fixtures`, and it does not construct an HTTP client or a database pool. `FIXTURES_DIR` still selects `FixtureRepository` and `fixtures/sample.json` for the sample GraphQL reads. `DATA_MODE=postgres` reads the same desk types through one `pg` pool per process, cached on `globalThis`, with `max` 4.

## Decisions

| Decision | Choice | Rejected |
| --- | --- | --- |
| Source | MLB Stats API, seasons 2023-2025 | Retrosheet and Chadwick. Seasons before 2023. The 2023 pitch clock, shift ban, and bigger bases are why the window starts there. |
| Language | TypeScript for the API, the client, and the tests | The Python pipeline on `c1-data-api` |
| Database | Postgres through `pg` and `DATABASE_URL` | A host-specific SDK. Azure. Phase 0 has no deploy config. Later hosting is Vercel Hobby and Neon free Postgres. |
| Raw responses | Gitignored `.cache/mlb/` | Committing MLB JSON into this public repo |
| API shape | Read-only GraphQL over `StatsRepository` | Mutations. A Retrosheet-shaped query API. |
| Models | None | Any paid LLM SDK or key |
| Career | The 2023-2025 window. "Career" in a split is that window. | Seasons before 2023. The spec's 2015-2025 backtest. Priors warm on 2023-2024 and the walk-forward is 2025. The scorecard in that backtest covers the seasons that are loaded. |
| On-base | OBP. On base is a hit, a walk, or a hit by pitch. The denominator is at-bats, walks, hit by pitches, and sacrifice flies. A sacrifice bunt is stored and left out. | wOBA. A raw MLB response as the public payload. |

## Phase 1

`StatsWriter` is the write seam. `StatsRepository` stays read-only. `ingestDate` reads one day's schedule, then each game's boxscore and live feed, through `MlbClient`. `PostgresWriter.writeBatch` upserts teams, people, games, appearances, and pitches on their natural keys. A second run with the same bodies does not change a content checksum.

`doubleheader_flag` stores the feed's `doubleHeader` (`N`, `S`, or `Y`). Both legs stay, because each has its own `game_pk`. Leg order is `start_time_utc`. There is no `game_number` column.

Pitches are stored only when `MlbClient.peek` finds the live feed in `.cache/mlb` or `fixtures/ingest`. A miss increments `feedsMissing`, does not call the transport, and leaves pitches already stored for that game. The game and its appearances are still written. A missing boxscore increments `boxscoresMissing` and that game is skipped. The other games on the date still commit. Game 778443's feed was 980,767 bytes.

Roster sync stores each snapshot and rebuilds stints from that history sorted by date, so replaying a snapshot or applying dates out of order leaves one set of rows. A player who leaves is closed on the day before the snapshot. A team change on a later day closes the old stint the day before and opens the new one that day. A team change on the same day keeps the earlier stint closed on that date (`from_date` = `to_date`) and opens the new team on the next day, so the ranges do not overlap. Overlap is per person and roster type, and `0004_integrity` rejects it in Postgres. Active and 40-man cover the same days on purpose. Handedness comes from a cached people response. A missing hand stays null. A pitch whose pitcher has no appearance is counted as `pitchesUnmatched` and skipped. The rest of the batch commits.

`listRosterStints` returns `optionState`, derived from `status_code` and not stored. `optionState` maps the codes this feed has shown. `A` is `active`. `RM` is `reassigned-to-minors`. `D10`, `D15`, and `D60` are `injured-list`. Any other code, and a missing code, is `unknown`. It is never `eligible`. The raw code and description are columns on `roster_stints`, added by migration `0002`. That migration is a deliberate extension of the Phase 0 contract. `0001` was not edited.

`pnpm integrity` prints a table and exits non-zero when a check fails. `pnpm verify` runs it. `pnpm backfill` and `pnpm refresh` write `ingest_runs.finished_at`. Without `--live` they skip a date whose schedule is not cached. The refresh workflow is `workflow_dispatch` only and does not pass `--live`.

`pnpm db:size` prints live table sizes and computes the estimate from `results/season-game-counts.json`: the first measured total plus the mean step times the remaining games. The schedules were requested with `gameType=R`. Every game in those responses has `gameType` R, so 7,409 is the regular-season count. Four games, pitches included, estimate to about 24.5% of 1 GB. One game is 352,256 bytes, which is 0.0328% of 1 GB. That single total is not multiplied by 7,409, because empty tables already occupy pages.

## Availability

`evaluateAvailability` in `api/src/rules/availability.ts` is pure. It takes appearances, an as-of date, and a rules object. It does not read the clock, the disk, the network, or Postgres. Time and venue-local dates are arguments.

Days of rest are the calendar dates strictly between the last counted appearance and the as-of date. Yesterday is 0. Two days ago is 1. An earlier game on the as-of date, one that started before the as-of game, is 0. No prior appearance is null. A later as-of date does not reduce that number when every appearance in the list is strictly before the earlier date.

The 3-day and 7-day windows are venue-local dates from 1 day back through N days back. They exclude the as-of date and the as-of `gamePk`. A game that starts at 22:10 ET and ends at 01:05 belongs to the start date. `restDate` uses `resumedOn` when a suspended game continued the next day. A same-day appearance counts as earlier today when its start is strictly before the as-of game. On the board (`sameDayOrder: "conservative"`, the default), when either start time is missing, or the two starts are equal, it still counts, and the reason is `pitched in another game today, start order unknown`. The scorecard passes `sameDayOrder: "strict"`: a same-day appearance counts only when its start time is known and strictly earlier than the scored game. The as-of game itself never counts. A later doubleheader game does not make the pitcher Down for the earlier game. `/board` resolves the club's game for 2024-06-18: the next leg that is not final, otherwise the last leg, and passes that `gamePk` and `startTimeUtc`. Both legs on one earlier date still count as two appearances.

A null pitch count or batter count does not become 0, and `completeness` is `partial` when any counted row is missing a count. The known numbers still add up. A cutoff the known sum already crosses still fires, and that cell shows the known total. When a count is missing and the known sum does not cross that window's cutoff, the cell says `incomplete`, the verdict is at least Limited, and the reason names the window (`yesterday pitch count missing`, `3-day pitch count missing`, `7-day pitch count missing`, or `3-day batter count missing`). A negative or non-integer count is missing too, and it is never added into a total. The drawer total for that line reads `Total <metric> incomplete`. Those reasons stay even when another rule has already made the row Down. Adding an appearance, with a count or with null, never makes the state more available.

Default cutoffs live in `api/src/rules/defaults.ts`. `parseRules` rejects a missing field, a fractional number, a negative number, and a low-confidence bound above the high bound. They are product choices, not MLB rules. Down if the pitcher worked each of the previous 2 calendar days, or threw 30 or more yesterday, or worked earlier today, or threw 50 or more in 3 days. Otherwise Limited if the pitcher worked yesterday, or threw 75 or more in 7 days, or faced 12 or more batters in 3 days. Otherwise Available. A start on the active roster whose last start was 3 or fewer days ago is short rest. Season appearances under 5 are low confidence, 5 to 14 are medium, and 15 or more are high.

`boardRows` keeps an active reliever, and a starter whose last start was 3 or fewer days ago. A starter on longer rest is left off. A pitcher with no counted appearance sorts first inside a state, because null days of rest is the most rest. Then fewer pitches over 7 days, then person id.

The web app is `web/`, Next.js App Router. Server components import `@dugout-desk/api/rules` and read through `StatsRepository`. `pnpm seed:fixtures` loads `fixtures/board.json` and `fixtures/gameday.json` into Postgres, including park name and probable pitcher ids from migration `0005_game_card`. Where a pitcher's `seasonAppearances` is higher than the appearances stored on the card, the seed inserts that many extra appearances with 0 pitches on dates in April 2024, outside the 7-day window, so the confidence chip is the count of stored rows. Those games are stored with `confidencePadding` true. The scorecard filters on that field. `gameDayHeader` turns one club's games into no game, a doubleheader ordered by first pitch, a TBD probable, a postponement, or a scheduled game. A doubleheader whose legs are all postponed or cancelled is a postponement. A postponed or cancelled leg of a doubleheader stays in the doubleheader and still names the opponent. First pitch is Eastern Time. `/board` renders `boardRows` for the roster active on 2024-06-18. A starter is a pitcher with `isStarter` on an appearance, and is listed only on short rest. A window with no appearances says how many days, not 0. The board banner uses `refreshBanner`. It stays quiet until the last successful refresh is past 36 hours. Then it says `data may be stale`, or `data last refreshed <timestamp ET>, refresh failing` when the newest run failed. The 36 hours are the default on that function. They are not a field on the availability rules object, because that object rejects unknown keys and `/how` prints it. `pnpm refresh:nightly` refreshes yesterday in Eastern Time through the existing cache-first client with live fetches off, and records one `ingest_runs` row. A thrown `RefreshSource` records `failed` and fires `refresh_failed`. A later success resolves that alert. `evaluateAlerts` does not write when the rule is already firing. `commitAlerts` is the only place that applies a transition, for the nightly refresh, the in-process ticker, and `pnpm alerts:check`. When `ALERT_WEBHOOK_URL` is set, that function posts `{rule, state, at, detail}` once per transition. It is unset in CI and in tests except one local stub. There is no scheduler in this phase. The e2e worker count is 1 because that failure test writes the shared database the other board tests read.

`/ops` is the admin page for errors, per-route latency, ingest runs, and SLO status. It uses the same token check as `/admin/reports` and is 404 without it. Errors keep a release (`RELEASE`, or `dev`), a route template, and a message of at most 200 characters with emails and digits removed. They do not keep a stack or a body. Client errors use `window.onerror` and `unhandledrejection` and `sendBeacon` to `POST /api/client-error`. Request metrics are one row per route per minute, kept 7 days. Error rows are kept 14 days. Both prunes run in `evaluateOps`. Availability is at least 99.5 percent non-5xx over 60 minutes, and `/board` p95 is under 150 ms over 15 minutes. Those two stay `no-data` and do not fire until the window has at least 20 requests. Board freshness is 36 hours and has no request minimum. Any ingest row still `running` for more than 15 minutes fires `ingest_stalled`, even when a newer run has already finished. A server error in the last minute fires `server_error`. Opening `/ops` only reads. It does not apply alerts. `pnpm alerts:check` and the in-process ticker both call `evaluateOps`. `register()` in `web/instrumentation.ts` starts that ticker once per process, every 30 seconds, and `unref`s the timer. `NODE_ENV=test` skips it unless `DUGOUT_OPS_TICK=1`. On a serverless host the ticker is best effort. The `alerts:check` cron, wired in P7, is the backstop. The same `register()` wraps the Node HTTP server so every page and route records one latency sample, including 5xx, under the route template. One process holds the request id in `AsyncLocalStorage` and prefixes SQL from the shared pool with `/* rid= */`. The id is accepted from `x-request-id` when it is at most 64 characters of letters, digits, and hyphens. `/api/boom` throws only when `DUGOUT_TEST_ROUTES=1`. That flag is for the test server. It is not set in production or in a deploy. Otherwise the route is 404. `onRequestError` stores the thrown error. The latency SLO across minutes uses the max stored p95 in the window. That is conservative: one bad minute fails the window. The exact nearest-rank check is per minute. `/ops` reads through the one shared pool.

`POST /api/event` stores anonymous events: board viewed, date selected, trace opened, card exported, and wrong-number reported. Props are an allowlist. A date must be a real calendar day. A metric must be one of the board columns. `DNT: 1` and `Sec-GPC: 1` return 204 and store nothing. The route uses the report body cap, the origin check, and the same hashed per-client and global rate limits. `POST /api/client-error` uses those same caps. Events older than 90 days are deleted on insert. The funnel is only on `/ops`. It is not a public page. The client sends with `sendBeacon` and ignores failure, so the page does not wait on it. Nothing stores an IP, a user agent, a cookie, a session id, or free text. A numeric cell opens the appearances behind it, with each appearance's pitches and batters faced. The total line equals the cell. If any count behind that line is missing, the line reads `Total <metric> incomplete` and not a number. The days-of-rest drawer names the last counted appearance and `last pitched <date>, <n> days of rest` instead of a pitch total. Each one links to MLB gameday and to `/game/<gamePk>`, which reads `listAppearances` and does not fetch MLB. `results/perf-p2.json` records two measurements, each 50 runs after 5 warmup runs: in-memory board p95 0.084 ms and trace p95 0.011 ms on 8 pitchers in one process, and server board p95 20.458 ms from HTTP GET `/board` against the seeded database. Tests write that file only when `PERF_WRITE=1`. The budget is 150 ms. The footer prints `assumptionLines` and the MLB notice from `fixtures/evidence/copyright.txt`. The build uses webpack so the api's `.js` import specifiers resolve to the TypeScript sources. Turbopack does not. There is no client secret and no LLM package.

## Scorecard

After a game is final, `scoreRange` recomputes each listed pitcher's pre-game verdict with `evaluateAvailability` as of that `gamePk` and start time, using strict same-day order. A same-day appearance counts only when its start is known and earlier. The inputs are the stored games, appearances, and roster stints. Games marked `confidencePadding` are seed rows for the confidence chip and are not scored. The headline names the date window and n. The verdict is not typed in. `scorecard_entries` stores the verdict, the first rule id (`driving_rule`, null when Available), whether the pitcher appeared, the pitches in that game, the outcome, and `rules_hash`. The primary key is `(game_pk, person_id, rules_hash)`, so a later threshold writes a new row and leaves the old one.

Accuracy is hits divided by hits plus misses, and only Down calls are judged. Down and appeared is a miss. Down and not appeared is a hit. Available and Limited are `unjudged`. The page reports how many of those calls appeared, and it does not call them right. A partial verdict is `incomplete` and stays out of the denominator. The May fixture replay is 2 hits and 1 miss, accuracy 0.667, n = 3, before and after strict same-day order, because the May games are already strictly ordered. `results/scorecard-p3.json` is that replay and was not regenerated. The other active arms on those dates are unjudged. The season page still says it is computed from the data loaded. Its headline is the rollup of non-padding games: Down-call accuracy 0.917 on n = 12 from 2023-01-01 to 2025-12-31 (11 hits, 1 miss). A same-day start counts toward scorecard membership only when `countsBefore` says it is known and strictly earlier. The live board still treats an unknown or equal same-day start as already thrown. Roster stints are calendar dates with no start time, so a same-day roster move covers the whole date. Season appearance counts include every stored appearance on or before that date; the scorecard does not display that count. `previousClubDate` picks the previous calendar date and skips confidence-padding games.

The scored population is `boardRows`. That is the active roster, with starters included only on short rest. The spec's "expired rests" is a what-changed bucket, not a scorecard outcome.

## Matchup

`classifyEvent` maps a feed `eventType` to `onBase` and `countsInObp`. `parsePlateAppearances` reads `allPlays[].matchup` and `result.eventType` from a live feed that is already cached. It does not call a new endpoint. `listSplitLines` sums plate appearances that count in OBP, for a hitter against pitcher hand and for a pitcher against batter side, by season and for the rows in the query. A date in `beforeDate` is excluded, so a morning-of query does not see that day's plate appearances. A pairing with no counted plate appearance has no row.

`fixtures/ingest/feed-1001.json` records Ada Ace (501) with four left-side plate appearances and one right-side walk. Bo Right (502) and Cal Lefty (503) are in that feed. The hand counts in `api/test/plate.test.ts` are a separate list.

`shrink` is `(onBase + priorWeight * mean) / (pa + priorWeight)`. When `pa + priorWeight` is 0, `shrink` returns `mean`. `mean` is the league on-base rate for that handedness pairing on the training rows. `priorWeight` is a beta-binomial method-of-moments fit on those rows, one weight per pairing, clamped to 20 through 100. The fraction of the way from the raw rate to the mean is `priorWeight / (pa + priorWeight)`. There is no pitcher term and no log5.

The matchup grid's columns are the opponent's nine active hitters with the most plate appearances in the 2023-2025 window. Lineups are not known before the game. A cell with no counted plate appearances against that pitcher hand says no data. `/card` ranks Available and Limited relievers by the lowest mean of the cells that have an estimate. The reason names that count. No data cells are left out. Down relievers are left off. A low-confidence number is flagged. Playwright opens the board, the grid, and the card with every non-local request aborted, and the test counts those requests at zero. PA confidence is low under 20, medium from 20 to 99, and high at 100 or more.

`pnpm backtest` calls `scoreSeason(generateSeason(20231209))`. Priors for a 2025 row are refit from those generated rows dated before the game. `scoreSeason` does not read `plate_appearances`. The committed file is `results/backtest.json`. It is a synthetic fixture season, not real MLB results. Real-season numbers wait for the later backfill. The availability scorecard in that file is `syntheticScorecard`, three games on 2023-06-15, 2024-06-15, and 2025-06-15. It is not a score of the generated rows.

## Stuff

`pitches` already stores one row per pitch. `velocity` is `numeric(4, 1)` from `pitchData.startSpeed`, `spin_rate` from `breaks.spinRate`, `pitch_type` from `details.type.code`, and `zone` from `pitchData.zone`. Missing values stay null. There is no new migration. A null speed is left out of the mean. It is not stored as 0.

The primary type is the most-thrown of FF, SI, and FC among pitches dated before the board date. If he throws none of those, it is his most-thrown type. A tie takes the type code that sorts first. The outing velocity is the mean `startSpeed` of that type in the outing. The season is the calendar year of the outing date. The baseline is the mean outing velocity for that season's outings strictly before the date. The trend is the last five outing velocities before the date, including an earlier season when one exists. Delta is the mean of the last two of those minus the baseline. Absolute delta under 0.5 reads "steady". Otherwise the read is "down X.X mph over last two outings" or "up X.X mph over last two outings". Fewer than two velocity outings, or no season baseline, reads "not enough outings".

`/board` shows that line on the row, on the mobile card, and at the top of the trace drawer. The desk card has no pitch rows, so every arm on 2024-06-18 reads "not enough outings". The known outing is person 10 in `fixtures/ingest/feed-1001.json`: fastballs at 95.4 and 96.2, mean 95.8, and a slider with a null speed.

## Constraints

`pitcher_constraints` stores overrides that can only make a verdict stricter. A public tool should not clear an arm the generic rules already hold. `pnpm constraints:load <file>` upserts on `id`. Running it twice does not add a second row. There is no public write and no admin page. The committed file is `fixtures/constraints.json`, and its person id is 42, who is not on the 2024-06-18 desk, so that card does not change.

A row is active when `starts_on` is on or before the date and `ends_on` is null or on or after the date. A pitch cap keeps the arm Limited, and Down when the known pitches in its window already reach the cap. A null pitch count is not treated as 0. No back-to-back is Down only when the arm appeared yesterday. Max appearances in a window is Down only when that count is already met. A constraint is the first reason only when it raised the verdict. When it did not, the driving rule stays first and the constraint follows it. The text is `pitch cap 25 (rehab, from 2024-06-01)`, and the trace drawer shows the same reasons.

## Usage cost

`projectUsage` appends one hypothetical appearance on the proposal date and runs `evaluateAvailability` for the next three dates. Those dates have no other game. The hypothetical row stores the proposed pitch count and 0 batters faced, because a null batter count would mark the window incomplete. Pitches must be a whole number from 1 to 120. An unknown arm, a Down arm, or an unknown game is a 400 page. Nothing is stored. A 35-pitch outing with no other appearance is Down the next day, because 35 is at least 30 yesterday, and Available on the two days after that, because 35 is under the 50-pitch line for three days.

## Leverage

`LIVE_POLL` defaults off. Tests, CI, and every read except a live poll do not re-pull a cached URL. The owner decides whether to turn polling on at P7. While it is off, `/live?gamePk=` shows the pre-game board and a not-live banner, and the MLB client is not called. While it is on, `/live` calls `readLiveFeed` through one shared `MlbClient` with `{ fresh: true }`, so that read skips the disk cache and does not write the response back. One server process holds the gate. `readLiveFeed` stores the in-flight promise for that `gamePk` before it waits, so overlapping calls share one fetch. The 15 seconds start when the request starts, not when the response arrives. A failed fetch drops that entry so the next call can retry, still through the one live request a second queue. The inning, outs, score, runners, batter, and on deck come from `liveData.linescore`. The ranked list uses the shrunk rate against that batter's hand, from plate appearances stored before the desk date. A failed fetch, or a feed with no linescore, shows the not-live board with the banner `live feed failed` or `not live`. Every `/live` response includes `<meta http-equiv="refresh" content="20">`, so the browser asks again every 20 seconds. A script was not added. The flag-off page is the pre-game board and does not list a ranked estimate.

`/live?gamePk=77001&replay=1&step=n` reads `fixtures/live/replay-77001.json` and does not use the network. The fixture stores synthetic appearances and split counts. `replayFromFeed` reads the due-up batter's hand, estimates each arm with `estimateVsHand`, then calls `livePanels`. A polled game does the same two calls from the desk's stored plates. Step 0 is a right-handed batter and step 1 is left-handed, so the ranking changes. Appearances on or after the desk date are left out of the median and of the tomorrow projection. Bea's stored rows are the desk card's 2024-06-17 appearances, so her tomorrow mark matches the desk. The recorded game is three innings, six half-innings. `gameStateAt` returns inning, half, outs, score, runners, batter, and on deck for that step. A step past the end, a negative step, or a non-integer step is 400. Warm-up status is not in the public feed, so the page says that and does not guess. The page lists ranked available relievers with the estimate, plate appearances, and confidence, lists burned arms separately, and marks an arm `Down tomorrow if used now` from `projectUsage` of tonight's outing on top of that arm's stored appearances, the same inputs `/cost` uses. It is not judged on a clean slate. The pitch count is `Math.ceil` of the median of real outings. A `confidencePadding` row, and any appearance with 0 or null pitches, is left out of the median. If none remain, the count is 20, which is under the 30-pitch Down line, so a clean-slate arm is not flagged. A median of 30.5 becomes 31 and is flagged. A median of 29.5 becomes 30 and is flagged on the line.

## Roster reality

The public roster feed in this repo states a status code and a stint start. It does not state options remaining or a confirmed recall. Those stay `unknown`. `D10`, `D15`, and `D60` are the injured list. The earliest return is the stint start plus 10, 15, or 60 days, and the page says computed, not confirmed. `RM` is optioned and is a recall candidate. The page says Triple-A only when the stored roster type is `Triple-A` or `AAA`. Otherwise it says minors (level not confirmed). Recall eligibility stays "not confirmed". `A` is not on the injured list and not optioned. Any other code, or a missing code, is unknown. The word eligible is not used. `/roster?date=` lists the club's pitchers on that date, including Ira on the 10-day injured list, Omar optioned to the minors, and Ned with no status. A `date` query that is not a real calendar day is 400 on `/`, `/board`, `/matchup`, `/card`, `/cost`, and `/roster`. A real date outside 2023-2025 still renders. `pnpm constraints:load fixtures/constraints.json` resolves that path from the directory where pnpm was invoked. `pnpm seed:fixtures` loads the same file into `pitcher_constraints`.

## What changed

`/board` compares the card with the club's previous game date. Off days and postponed or cancelled games are skipped, so 2024-06-18 compares with 2024-06-17. Three buckets. More available means the state improved, and the reason is the rule that no longer applies. Less available means the state worsened, and the reason is the new rule. Roster changes are arms added to or removed from the active roster between those dates, with the status description. A rest that expires and makes the arm more available is the first bucket. A starter who falls off the board because the last start is no longer short rest, and who is still on the active roster, is not a roster change.

## Mobile

At 390px `/board` hides the table and shows one card per pitcher: name, state, reason, 3-day pitches, 7-day pitches, rest, and the stuff line. Links and buttons are at least 44 by 44 pixels. The page does not scroll horizontally. A sticky nav sits at the bottom. Print keeps the table. Lighthouse's current mobile audit for tap targets is `target-size`. The script records that id under `tap-targets` in `results/lighthouse-p3.json`. Both that audit and `color-contrast` scored 1.

## Reports

`POST /api/report` is a public write. The body is `{ cellPath, note? }`. `cellPath` is `<date>/<personId>/<metric>` and must be a numeric cell on the board that date would render. Anything else is 400. The note is optional plain text, at most 500 characters. The row stores `id`, `cell_path`, `note`, `value_shown`, and `created_at`. It does not store an IP address, a user agent, or the rate-limit key. That key is a hash held only in process memory. The client key is the first `x-vercel-forwarded-for` entry, otherwise `x-real-ip`, otherwise `anon`. Raw `x-forwarded-for` is ignored. The eleventh stored report from that key in an hour is 429, and the 101st stored report in the hour is 429 across all keys. A 400 does not spend the cap. A body over 4096 bytes is 413 `{"error":"too large"}`, including a lying `content-length`. When the route reads a body whose byte length disagrees with `Content-Length`, and the body is within 4096, the response is JSON 400 `{"error":"content length"}`. When the bytes on the wire are longer than `Content-Length`, Node's HTTP parser gives the route only the declared prefix and treats the rest as another message. That second message is not a valid request, so the parser answers 400 with an empty body (`HPE_INVALID_METHOD`) before those bytes can be stored. Nothing past the declared length is read. A declared length over 4096 is still JSON 413. `Content-Type` must be `application/json` (415 otherwise). A present `Origin` is compared with `SITE_ORIGIN` when that env is set, and otherwise with the `Host` header plus the protocol on the request URL. It is never compared with `x-forwarded-host` or `x-forwarded-proto`. A mismatch is 403. Next rewrites `request.url` to localhost, so that URL is not the site origin when `Host` is present. `/admin/reports` compares the token with `timingSafeEqual` and returns 404 unless a header `x-admin-token` or cookie `admin_token` matches `ADMIN_TOKEN`. If `ADMIN_TOKEN` is unset, the page is 404. Fixture mode keeps the same store interface in memory. There is no email.

## How this is computed

`/how` prints `howText(defaultRules)`. The cutoffs in that text are the live rules object, so a change in `api/src/rules/defaults.ts` changes the sentence. The test checks that the page names every board column and every defined term in the glossary table. The board header and the footer link to it.

## Failure modes

The feed can be down, rate-limit, or time out. The client retries four times and then throws `MlbGiveUpError`. A later run with the same URL reads the cache and does not call the network. Tests never depend on the feed.

The report caps of 10 per client key and 100 overall are per process. On Vercel each isolate keeps its own counters.

The feed can change shape. Parsers throw, or a trimmed field comes back null, instead of inventing a value. The fixture hash check throws `FixtureHashError` if a committed file changes without a manifest update.

## Trust

The repo, the CI config, the fixtures, and the images hold no secrets. The MLB API needs no key. The server has no LLM code path. `api/test/policy.test.ts` fails the build if the API manifest depends on an LLM SDK, if a committed fixture exceeds 20 KB, if `.cache/` or `data/raw/` is tracked, or if a tracked file contains a private key block or an AWS access key id.
