# Changelog

## 2026-12-10 p7c

- A statement timeout is marked on the response object. A client abort cannot make the next request with that id return 503.
- Every page and route handler uses that mark. A canceled query is HTTP 503 JSON with the request id.
- The list-limit check scans `api/src` for SQL in any quote style and for Drizzle selects without a limit.
- The board load at this tree is p50 95.305 ms, p95 123.167 ms, p99 215.995 ms (`results/load-board.json`, sha `6563e41065ed63378782e3c643682d6a7e2f53b3`). That sha stays an ancestor of HEAD, and later commits in the range touch only results, docs, tasks, and this file.

## 2026-12-10 p7.2

- A page whose query is canceled (`57014`) is HTTP 503 JSON with the request id. The mark is the request id, read when Node writes the response.
- `board_appearances.refreshed_at` is computed inside the view at refresh time. An empty view is not cached. Migration `0021_view_stamp` drops `board_refresh`.
- The `server_error` test uses its own timestamp, so leftover error rows do not turn it red.
- Report, event, and client-error keys use the same client-key function as the visitor limit. Off Vercel, spoofed forwarding headers share one bucket.
- List reads of reports, events, errors, metrics, alerts, and ingest runs stop at 1000 rows.
- The board load at this tree is p50 95.103 ms, p95 116.973 ms, p99 135.601 ms (`results/load-board.json`, sha `d5edeb6dd7a757aea044d32516a5fcc0d836f823`). That sha stays an ancestor of HEAD, and later commits in the range touch only results, docs, tasks, and this file. The verify job fetches full git history so the check can see it.

## 2026-12-10 p7.1

- Alert deliveries for one rule stay in order. A later transition waits until the earlier one is delivered or abandoned after 3 attempts. Abandoned rows show on `/ops`.
- The board cache key is `board_appearances.refreshed_at`. Nightly refreshes the view before the ingest run is marked ok. Migration `0020_order_and_stamp` adds that stamp and `alert_deliveries.abandoned_at`.
- A Postgres statement timeout (`57014`) is HTTP 503 JSON with the request id for GraphQL and page routes. List queries are capped at 1000 rows.
- Address redaction normalizes to NFKC before matching, so a fullwidth `@` is redacted.
- The visitor rate-limit key is the platform forwarding headers on Vercel and the socket address elsewhere. The cap is per process. The demo seed size is about 9 MB (varies by run; last measured 9239575 bytes). Neon free storage includes a 20 GB account total.
- The board load at this tree is p50 99.060 ms, p95 125.549 ms, p99 175.820 ms (`results/load-board.json`, sha `b848c349cc355b36afa361f2ad9d42c00f42abfd`).

## 2026-12-10 p7

- The README quickstart is fixture mode. `bash scripts/check-quickstart.sh` builds if needed and checks `/board`. `pnpm demo:record` writes `docs/demo.gif`.
- Public routes are limited to 10000 requests per visitor per minute in each process. List queries stop at 1000 rows. A canceled statement is JSON 503 with the request id. CI runs gitleaks and `pnpm audit --prod --audit-level high`.
- `/board` reads the `board_appearances` materialized view. Person and pitch lookups for that page are batched. The computed model is reused until the ingest stamp changes. A 2000-request load at concurrency 20 recorded p95 119.094 ms.
- Vercel Hobby and Neon free are the deploy target. `scripts/deploy/up.sh` and `down.sh` take `VERCEL_TOKEN` and `NEON_API_KEY`. `pnpm deploy:local-rehearsal` drops and recreates a local database without those tokens. `LIVE_POLL` stays unset. Nightly refresh and the 5 minute alert check wait for `DUGOUT_DEPLOYED=true`. The Postgres pool max is 3. The demo seed is 8.8 MB.
- A failed alert post stays queued when the rule resolves. Each transition is its own delivery, claimed before it is posted, so two overlapping checks send a firing once. The ops ticker skips a tick while the previous one is running.
- `server_error` counts stored server errors only. Client beacons are source `client`.
- The in-memory latency buffer keeps bucket counts. `/ops` prints `no-data` when an SLO has no sample. Email redaction covers `local@host` after zero-width characters are removed. `error_class` is letters, digits, and underscores, or `Error`.
- When `SITE_ORIGIN` is unset, `Origin` matches the `Host` header on http or https. A report `note` keeps digits and drops email addresses.

## 2026-12-10 p6.2

- Route templates come from one list of the app routes. Anything else is stored as `other`.
- Board latency over 15 minutes uses a fixed log histogram and reports the bucket's upper edge. Migration `0016_observe_fix` adds that column and webhook delivery attempts.
- Middleware returns a request id on every non-static path. A webhook post times out after 3 seconds and retries at most 3 times. A Postgres error stores its code and no message. Playwright reseeds at the start of each run.

## 2026-12-10 p6.1

- Unhandled server errors are stored from `onRequestError`. A 30 second ticker flushes metrics and fires alerts without opening `/ops`.
- Every request records one latency sample, including 5xx. `/ops` uses the shared pool. Alert webhooks post from `commitAlerts`. A stuck run still fires when a newer run has finished.
- Client-error and event rate limits hash the client key. The report e2e matches its own note, and Playwright runs twice.

## 2026-12-10 D41

- Anonymous events for the board, a date, a trace, a card export, and a wrong-number report. `DNT` or `Sec-GPC` stores nothing. `/ops` shows the daily funnel. There is no public analytics page.

## 2026-12-10 D40

- Server and client errors are stored with a release, a route template, and a scrubbed message. `/ops` shows errors, latency, ingest, and SLO status, and it is hidden without `ADMIN_TOKEN`.
- Request metrics keep 7 days. Three SLOs and a stalled ingest fire alerts. A request id is returned, logged, and prefixed on SQL from that request.

## 2026-12-10 D21

- `pnpm refresh:nightly` refreshes yesterday in Eastern Time and records an `ingest_runs` row. A failed run shows `data last refreshed <timestamp ET>, refresh failing` on `/board` and fires `refresh_failed`. A later success resolves that alert. Past 36 hours with a successful run, the banner says `data may be stale`.

## 2026-12-10 p6

- Overlapping live reads of one game share one fetch. The 15 second gate starts when the request starts. One server process holds that gate. A failed fetch can be retried.
- Replay ranking follows the due-up batter's hand through `estimateVsHand` and `livePanels`, the same calls the desk uses. Tomorrow marks ignore appearances on or after that date. Bea's mark matches the desk card.
- `POST /api/report` compares `Origin` with `SITE_ORIGIN` or `Host`, never with `x-forwarded-host`. A `Content-Length` shorter than the bytes on the wire is an empty 400 from the HTTP parser. The extra bytes are not stored.

## 2026-12-10 p5.2

- Down tomorrow uses the arm's stored appearances plus tonight's outing, the same inputs as `/cost`. The median ignores confidence-padding rows and 0 or null pitch counts.
- `LIVE_POLL=1` reads the live feed with `{ fresh: true }`. That read skips the disk cache and does not write it back. Other reads still never re-pull a cached URL.
- A pitch cap is the first reason only when it raised the verdict. A `content-length` that does not match a small body is 400. Impossible dates never reach Postgres.

## 2026-12-10 p5.1

- `/live` with `LIVE_POLL=1` fetches through one shared rate-limited client and reads `liveData.linescore`. The page refreshes every 20 seconds. A failed fetch shows the not-live board.
- Replay and live pages list ranked arms, burned arms, and who is Down tomorrow. The median outing is rounded up.
- A date that is not a real calendar day is 400. `pnpm constraints:load fixtures/constraints.json` works from the repo root, and `seed:fixtures` loads that file.
- A replay step past the end is 400. Minors arms are not labeled Triple-A unless the stint says so. The soak log counts the requests it sends.
- `seedDesk` ends idle transactions from this app before it truncates, so a leftover lock does not wait out the statement timeout.

## 2026-12-10 D39

- `/roster` shows injured-list status, a computed return date, and option status from the stored code.
- Options remaining and recall eligibility stay unknown unless a stored field states them. Unknown is never shown as eligible.

## 2026-12-10 D38

- `/live?gamePk=77001&replay=1&step=n` replays six recorded half-innings with no network. Warm-up status says it is not in the public feed.
- `LIVE_POLL` is off. `/live` without a replay shows the pre-game board and does not fetch MLB.

## 2026-12-10 D37

- `/cost` projects the next three days if one reliever pitches tonight. A 35-pitch outing is Down tomorrow and Available the two days after.
- Pitches outside 1 to 120, an unknown arm, and a Down arm are 400. Nothing is stored.

## 2026-12-10 D36

- A stored pitcher constraint can make one arm stricter. It cannot make anyone more available.
- `pnpm constraints:load <file>` upserts `fixtures/constraints.json`. The reason shows on the board when the row binds.

## 2026-12-10 D35

- `/board` shows each reliever's fastball velocity over the last five outings, the delta against his season baseline, and a one-line read.
- A missing pitch speed stays null. Fewer than two outings reads "not enough outings".

## 2026-12-10 p4-minor

- `recommend` names how many hitters entered the mean. No data cells are left out.
- `shrink` returns the mean when `pa + priorWeight` is 0.

## 2026-12-09 D19

- Playwright walks the board, the matchup grid, and the card with every non-local request aborted.
- The test fails if the route handler sees an external request.

## 2026-12-09 D18

- `/card` ranks the available relievers by the lowest mean shrunk rate. The sentence names how many hitters entered that mean. No data cells are left out. Down arms are left off. Limited arms stay, with the state in the reason.
- The page is one letter-size sheet. A low plate-appearance count is flagged. The source line names MLB.

## 2026-12-09 D17

- `/matchup` lists the club's active relievers whose loaded appearances do not include `isStarter`, and it also drops the day's probable starter, against the opponent's nine hitters with the most plate appearances.
- A cell shows the shrunk estimate, the plate appearance count, and a confidence chip. An empty pairing says no data.
- PA confidence is low under 20, medium from 20 to 99, and high at 100 or more.

## 2026-12-09 D16

- `pnpm backtest` scores a seeded synthetic 2025 season against a league-mean baseline.
- The report is `results/backtest.json`. It is a synthetic fixture season, not real MLB results.
- A plate appearance dated D is scored only from rows before D. The availability scorecard covers 2023, 2024, and 2025.

## 2026-12-09 D15

- A platoon rate shrinks toward the league mean by `(onBase + k * mean) / (pa + k)`.
- `k` is a method-of-moments prior weight in plate appearances, clamped to 20 through 100, and returned with every estimate.
- A 5-PA sample moves at least 0.8 of the way to the mean. A 400-PA sample moves at most 0.2.

## 2026-12-09 D14

- Plate appearances from a cached live feed are stored in `plate_appearances` (migration `0010`).
- Hitter and pitcher splits by hand report plate appearances and on-base count, by season and for the 2023-2025 window.
- Ada Ace, Bo Right, and Cal Lefty are the hand-counted spot check. Ada is stored with the side she batted.

## 2026-12-09 p3-minor

- The quickstart names Postgres 16, through Docker or a local install.
- `/how` states the medium confidence band from the live rules. The how-page test checks glossary terms, not every token in the definitions.
- `0009_drop_scorecard_as_of_idx` drops `scorecard_entries_as_of_date_idx`. Nothing selects scorecard rows by `as_of_date`.

## 2026-12-09 p3.2

- Scorecard membership uses the same strict same-day predicate as the verdict. A later, equal, or unknown start does not put a starter on the card.
- The scorecard headline uses the singular for one hit or one miss. `Content-Type` must be exactly `application/json`. Previous-game selection skips confidence-padding games.
- `/how` and the glossary both say the board counts an unknown or equal same-day start and the scorecard counts only a known, strictly earlier one. The report caps are per process.

## 2026-12-09 p3.1

- Report rate limits ignore a spoofed `X-Forwarded-For`, cap the process at 100 stored reports an hour, and reject bodies over 4096 bytes.
- The scorecard counts a same-day appearance only when its start is known and earlier. Confidence-padding games are marked and left out of the headline.
- `/how` lists every engine reason, including a missing window count under the cutoff. `/scorecard` fits a 390px screen. `verify-offline` stops once if Postgres is down.

## 2026-12-09 D34

- `/how` explains every board field, the formulas, and the cutoffs from the live rules config.
- The board and the footer link to it. A new board column without a mention on `/how` fails the test.

## 2026-12-09 D33

- At 390px the board is one card per pitcher. Targets are at least 44px, and the page does not scroll sideways.
- `pnpm --filter @dugout-desk/web lighthouse` checks the mobile tap-target and contrast audits. The summary is `results/lighthouse-p3.json`.

## 2026-12-09 D32

- A Report control on a numeric cell posts the cell path and an optional note to `POST /api/report`.
- `/admin/reports` lists those rows when `ADMIN_TOKEN` matches. Otherwise it is a 404. The eleventh report in an hour is 429.

## 2026-12-09 D31

- `/board` opens with what changed since the club's previous game. Off days and postponed games are skipped.
- The three buckets are more available, less available, and roster changes. An expired rest is more available.

## 2026-12-09 D30

- `pnpm scorecard --from <date> --to <date>` recomputes pre-game verdicts for final games and upserts `scorecard_entries` (migration `0006_scorecard`).
- Accuracy is hits over Down calls. The May fixture replay is 0.667 on n = 3, in `results/scorecard-p3.json`.
- `/scorecard` and `/scorecard/game/[gamePk]` recompute that card. Available and Limited calls stay unjudged.

## 2026-12-09 p2-minor

- `formatAge` uses the singular for one hour and one minute.
- `web/next-env.d.ts` and the Next-generated `web/AGENTS.md` stay out of git, so `next dev` and `next build` leave `git status` clean.

## 2026-12-09 p2.2

- One `pg` pool per process. Three hundred `/board` reads plus fifty concurrent stay on at most five dugout connections.
- A same-day appearance counts when it started earlier, and also when the start order is unknown or equal. `/board` passes the club's as-of game.
- Starts after the as-of date do not change who is on the board. A missing drawer count reads incomplete. A bad `gamePk` is a 404.
- Fixture mode serves the same desk card as `pnpm seed:fixtures`. The no-Postgres quickstart shows the board.

## 2026-12-09 p2.1

- A missing pitch count no longer clears a cutoff the known pitches already crossed. A window that is still incomplete keeps its missing-count reason, including when the row is already Down. A same-day appearance counts as earlier today only when its start is strictly earlier.
- A postponed doubleheader is postponed. A postponed or cancelled leg still shows the opponent, probables, park, and first pitch.
- A bad `?date=` is a 404. A real date with no games does not show another day's card.
- The header and the board read Postgres through `StatsRepository`. `pnpm seed:fixtures` loads the desk card. Migration `0005_game_card` stores the park name and probable pitcher ids.

## 2026-12-09 D13

- A numeric cell opens a drawer of the appearances behind it, with an MLB gameday link and a link to `/game/<gamePk>`.
- Every appearance id on the board resolves to a stored appearance. Fifty fixture runs of the board and the trace stay under the 150 ms and 100 ms budgets. See `results/perf-p2.json`.

## 2026-12-09 D12

- `/board` lists the 2024-06-18 card in availability order, with the reason on the row and a confidence chip.
- An empty window says "no appearances in N days" instead of 0. A stamp older than 2 hours banners the schedule, and older than 3 hours banners the roster too.

## 2026-12-09 D11

- The game-day header reads the desk card through `StatsRepository`. Four dates cover no game, a doubleheader, a TBD starter, and a postponement.
- Playwright, Chromium only, checks the doubleheader page and blocks every host except localhost.

## 2026-12-09 D10

- Cutoffs stay in `api/src/rules/defaults.ts`. `parseRules` rejects a bad value with the field name.
- `boardRows` is the bullpen list. Raising the 3-day pitch cutoff from 50 to 51 changes only the pitcher who sat on 50.
- The Next.js app footer shows those cutoffs and the MLB notice.

## 2026-12-09 D09

- `evaluateAvailability` is a pure function in `api/src/rules`. It returns Available, Limited, or Down from the default cutoffs, with the appearance ids behind each total.
- Venue-local dates, a game that ends after midnight, a resumed suspended game, and doubleheaders are covered by hand-computed cases. fast-check checks that more workload never improves the state and a later as-of date never reduces rest.

## 2026-12-09 p1 minors

- `optionState` uses `Object.hasOwn`, so `toString`, `constructor`, `valueOf`, and `__proto__` are `unknown`.
- `syncRoster` upserts people in person-id order. Concurrent `active` and `40Man` syncs of the same people no longer deadlock.
- `pnpm backfill` prints one line and exits 1 when a date is outside 2023-2025.
- `docs/schema.md` no longer says it was generated. The README says a missing live feed is never fetched.

## 2026-12-09 p1.2

Fixes after the check of tag `p1.1`. Tag `p1.1` is unchanged. Tag `p1.2` points at this merge.

- A skipped live feed no longer deletes pitches already stored. `writeBatch` replaces pitches only for games whose feed was parsed.
- A missing boxscore is skipped and counted as `boxscoresMissing`. The other games on that date still commit.
- Negative `batters_faced`, `runs`, and `earned_runs` each have their own integrity message. `listRosterStints` returns `optionState` derived from `status_code`. Roster sync takes an advisory lock for the roster type. `pnpm db:size` input totals include `roster_snapshots`.

## 2026-12-09 p1.1

Fixes after the check of tag `p1`. Tag `p1` is unchanged. Tag `p1.1` points at this merge.

- Replaying roster snapshots, in any date order, rebuilds one set of stints from the stored history. A same-day team change keeps the earlier stint closed on that date and opens the new team the next day. Migration `0004_integrity` rejects overlapping stints and negative counts. `0001`, `0002`, and `0003` are unchanged.
- A live feed that is not cached is skipped. `ingestDate` does not call the transport for it. The game and appearances still commit. A pitch with no appearance is counted and skipped.
- `pnpm integrity` also checks Postgres when `DATABASE_URL` is set, and a 2022 season fails the dataset check.
- `pnpm db:size` computes the estimate from `results/season-game-counts.json` as the first measured total plus the mean step times the remaining games.

## 2026-12-09 p1

Phase 1 data spine (D05, D06, D07, D08) on branch `p1-data-spine`. Tag `p1` points at the merge into `main`.

Commits on the branch before that merge:

- `a14a667` Cache rollback keeps a shared body, a missing body is refetched, repeated season and date parameters are checked, and DNS reverse, lookupService, and `dns.promises.Resolver` are blocked.
- `6b25210` D05. Idempotent upsert of games, appearances, and pitches for a date.
- `dcaec7d` D06. Dated roster stints, handedness, and migration `0002_roster_status`.
- `f1466d8` D07. `pnpm integrity` fails the build on a planted bad fixture.
- `d2dd7f9` D08. `pnpm backfill`, `pnpm refresh`, `ingest_runs`, the fixture manifest, and the database size estimate.

## 2026-12-09 p0.2

Fixes after the check of tag `p0.1`. Tags `p0` and `p0.1` are unchanged. Tag `p0.2` points at this merge.

- A cache `put` writes the new body beside the old one, then the manifest. A failed manifest write leaves the previous body readable. One corrupt entry is a cache miss that the client refetches and replaces. A broken manifest is still a hard stop.
- `dns.resolve*` and `Resolver` are blocked with the other outbound calls.
- An empty body or a truncated JSON string is not cached. `text/plain` responses, including the usage notice, still are.
- The README usage notice matches `fixtures/evidence/copyright.txt` byte for byte. Split filters use `SplitHand` so it is not the person `Hand` type, which includes `S`.

## 2026-12-09 p0.1

Fixes after the first independent check of tag `p0`. Tag `p0` is unchanged. Tag `p0.1` points at this merge.

- Live `get()` calls share a queue, so overlapping calls still start at least 1000 ms apart.
- Disk cache manifest writes use a lock and a unique temp file. A manifest whose `entries` field is not an array is an error and is left in place.
- The offline socket block understands Node's array form of `socket.connect`. A public IP is refused. Local Postgres is not.
- A truncated JSON body is not cached. HTTP 408 uses the same backoff as 429.
- Recorder, URL builders, the client, and `games(date)` reject a date that is not a real day in 2023 through 2025.
- An empty `DATA_MODE` selects fixtures.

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
