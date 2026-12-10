# Low level design

## Modules

`MlbClient.get(url)` in `api/src/mlb/client.ts` is the only live HTTP path.

```ts
get(url: string): Promise<{ status: number; body: Uint8Array; fromCache: boolean }>
```

It takes a `Clock`, an `HttpTransport`, and a `CacheStore`. Live calls run one at a time on an in-process queue, so overlapping `get()` calls still start at least 1000 ms apart. Status 408, 429, or 5xx, and `TimeoutError`, sleep 2000, 4000, 8000, then 16000 ms. The fifth failure throws `MlbGiveUpError`. A 2xx body is stored only when it is valid JSON, or when it is not a JSON document at all (the usage notice is text). A truncated JSON document is not stored. Any other status is returned and not stored. A cache hit does not call the transport and does not sleep. A URL with `season` or `date` outside a real calendar day in 2023 through 2025 is rejected before the cache and the network.

`DiskCache` writes `.cache/mlb/manifest.json` and a body file named by the SHA-256 of the body. `put` holds an in-process lock, writes a unique temp file, and renames it. `get` returns null on a miss. A body whose hash does not match its manifest entry, or a missing body file, throws `CacheCorruptError` with scope `entry`. `MlbClient.get` treats that as a miss, refetches, and the next successful `put` replaces the entry. A manifest whose `entries` field is not an array, or whose entries are not objects, throws `CacheCorruptError` with scope `manifest`, and the client does not rewrite it. `put` reads that manifest before it writes a body file. After a manifest write, successful or failed, `put` re-reads the published manifest and deletes a body only when no published entry names that hash. Unreferenced files under `bodies/` do not survive a `put`.

`recordDate(date, client)` in `api/src/mlb/record.ts` refuses a date that is not a real day in 2023 through 2025 with `SeasonWindowError` before any request. The schedule URL builders apply the same check. Otherwise it fetches the day's schedule, then the first game's box score, live feed, and active roster, all through `MlbClient`. `pnpm fixtures:record --date YYYY-MM-DD` points that at `DiskCache`. It does not write `fixtures/`.

`verifyFixtures(dir)` reads `fixtures/manifest.json` and checks every listed file. `FixtureMissingError` names the path. `FixtureHashError` names the path on a bad SHA-256 or a bad byte length.

`StatsRepository` in `api/src/repository/stats.ts`:

```ts
ping(): Promise<"ok" | "down">
dataVersion(): Promise<string | null>
listTeams(): Promise<Team[]>
getPerson(id: number): Promise<Person | null>
getGame(gamePk: number): Promise<Game | null>
listGamesByDate(officialDate: string): Promise<Game[]>
listAppearances(gamePk: number): Promise<Appearance[]>
listRosterStints(teamId: number, onDate: string): Promise<RosterStint[]>
listPitches(appearanceId: number): Promise<Pitch[]>
listSplits(query: SplitQuery): Promise<SplitLine[]>
listPlateAppearances(beforeDate?: string): Promise<DatedSplitInput[]>
listConstraints(onDate: string): Promise<PitcherConstraint[]>
```

`FixtureRepository` calls `verifyFixtures` once, in its constructor, then serves the loaded `fixtures/sample.json` on later reads. Its data version is the dataset's `dataVersion`. The default web `DATA_MODE=fixtures` path does not use that sample. It calls `buildDeskCard()`, the same function `pnpm seed:fixtures` inserts, and serves it from `DeskMemoryRepository`. `PostgresRepository` runs the same methods with Drizzle against one shared pool. Its data version is `max(games.official_date)`. `createRepository` selects the adapter from `DATA_MODE`. An unset or empty value means the desk card. `listPersonAppearances(personIds, throughDate?)` drops games after `throughDate`.

`pnpm codegen` prints the Pothos schema to `api/schema.graphql` and writes `api/src/generated/graphql.ts`. Later tasks use those files and do not edit them.

## Ingest

```ts
ingestDate(date: string, client: MlbClient, writer: StatsWriter, options?: { live?: boolean }): Promise<{ games: number; appearances: number; pitches: number; feedsMissing: number; boxscoresMissing: number }>
```

`parseSchedule`, `parseBoxscore`, and `parseLiveFeed` in `api/src/ingest/parse.ts` turn feed JSON into rows. A postponed or suspended `detailedState` is stored as `games.status`. `gamesStarted > 0` marks a starter. Anyone in the boxscore `pitchers` array becomes an appearance, including a position player. Pitch numbers restart at 1 for each pitcher, in feed order. `MlbClient.peek(url)` reads the cache and does not call the transport. `ingestDate` uses it for the live feed. A miss adds one to `feedsMissing`. `writeBatch` returns `{ pitchesUnmatched }`. Pitches whose pitcher has no appearance are not inserted.

```ts
writeBatch(batch: IngestBatch): Promise<{ pitchesUnmatched: number }>
```

`PostgresWriter.writeBatch` runs in one transaction. Inserts use `ON CONFLICT` and update only when a stored value `IS DISTINCT FROM` the new value. A second identical run does not change the checksum in `api/test/ingest.integration.test.ts`. For each game in `gamesWithKnownPitches`, the writer deletes `plate_appearances` for that `game_pk` and inserts the batch. A second run writes the same rows.

```ts
classifyEvent(eventType: string): { onBase: boolean; countsInObp: boolean } | null
parsePlateAppearances(body: Uint8Array): ParsedPlateAppearance[]
listSplitLines(rows: readonly DatedSplitInput[], query: SplitQuery): SplitLine[]
```

`classifyEvent` returns null for an event type it does not know, and `parsePlateAppearances` throws `IngestShapeError`. A play with no `result` is skipped. `batSide.code` and `pitchHand.code` must be `L` or `R`. `listSplitLines` is the split both repository adapters return. `beforeDate` drops rows on that date and later.

```ts
leagueMean(rows: readonly CountPair[]): number
fitPriorWeight(rows: readonly CountPair[]): number
shrink(sample: CountPair, mean: number, priorWeight: number): ShrinkEstimate
```

`fitPriorWeight` is Kleinman's method of moments on the per-player `(pa, onBase)` rows. A non-positive intraclass correlation returns 100. A weight below 20 or above 100 is clamped. `ShrinkEstimate` is `{ estimate, pa, onBase, mean, priorWeight }`. When `pa + priorWeight` is 0, `estimate` is `mean`.

```ts
generateSeason(seed: number): SyntheticPa[]
scoreSeason(rows: readonly SyntheticPa[]): BacktestReport
runBacktest(seed?: number): string
```

`runBacktest` returns canonical JSON with sorted keys. `pnpm backtest` writes `results/backtest.json`. A prediction dated D uses only rows with `date < D`.

```ts
matchupGrid(input): MatchupGrid
paConfidence(pa: number): "low" | "medium" | "high"
```

`/matchup` reads the game, the club's active relievers who have not started, and the opponent's active hitters. `matchupGrid` keeps the nine hitters with the most plate appearances before the game date.

```ts
primaryPitchType(pitches): string | null
outingVelocity(pitches, primary: string): number | null
stuffTrend(outings: readonly number[], baseline: number | null): StuffTrend
stuffLine(outings: readonly StuffOuting[], asOf: { date: string; season: number }): string
withConstraints(availability, constraints, appearances, asOf): Availability
constraintLabel(row: PitcherConstraint): string
parseConstraints(body: unknown): PitcherConstraint[]
```

`withConstraints` returns the same object when no active row binds. Otherwise it raises the state to Limited or Down and puts the constraint label first in `reasons`. `boardRows` passes only the rows for that `personId`.

```ts
projectUsage(state: UsageState, proposal: { personId, pitches, date }, days = 3): UsageDay[]
parseCostQuery(input): { ok: true, date, gamePk, pitcher, pitches } | { ok: false, message }
rejectProposal(rows, personId): string | null
```

`GET /cost?date=&gamePk=&pitcher=&pitches=` returns 200 with the next three days, or 400 when the query is not a date, the game is not that date, pitches is outside 1 to 120, the pitcher is not on the board, or the pitcher is Down.

```mermaid
sequenceDiagram
  participant page as /cost
  participant repo as StatsRepository
  participant project as projectUsage
  page->>repo: roster, games, constraints for the date
  page->>project: board plus one hypothetical appearance
  project-->>page: three days, counts with and without, changed arms
```

```ts
rosterFact(stint: RosterStintView): RosterFact
renderRoster(fact: RosterFact): string
gameStateAt(feed: { plays: RecordedFeed["plays"] }, step: number): GameState
panelsForHand(arms, burned, date, batterHand, plates, constraints?): LivePanels
replayFromFeed(feed, step): LivePanels
rankLive(arms, burned): LiveArm[]
cannotReturnTomorrow(state, personId, date, outingPitches): boolean
readLiveFeed(client, gamePk, now, env): Promise<unknown | null>
```

`RosterFact` uses `yes | no | unknown`. `renderRoster` prints unknown as "unknown" or "not confirmed". `GET /roster?date=` lists the club's pitchers. A date that is not a real calendar day is 400.

`GET /live?gamePk=` with `LIVE_POLL` unset returns 200 and the pre-game board. `replay=1&step=n` returns that half-inning from the committed fixture. A missing replay is 404. A `gamePk` that is not an integer is 400. A step that is not a whole number inside the fixture is 400.

```mermaid
sequenceDiagram
  participant page as /live
  participant file as replay fixture
  participant state as gameStateAt
  participant feed as readLiveFeed
  page->>page: meta refresh 20s on every response
  alt replay=1
    page->>file: read replay-gamePk.json
    page->>state: feed, step
    state-->>page: half-inning, ranked arms, burned, tomorrow
  else LIVE_POLL on
    page->>feed: one process, shared in-flight promise, 15s from the request, fresh, not stored
    feed-->>page: linescore or not-live banner
  else LIVE_POLL off
    page->>page: pre-game board, not live, zero fetches
  end
```

`StuffTrend` is `{ velocities, delta, read }`. `stuffTrend` uses the last five velocities. `delta` is null and `read` is `not enough outings` when fewer than two velocities were passed or `baseline` is null. `stuffLine` drops an outing on or after `asOf.date`, picks the primary type from the pitches that remain, and passes that season's mean outing velocity as the baseline.

```mermaid
sequenceDiagram
  participant page as /matchup
  participant repo as StatsRepository
  participant grid as matchupGrid
  page->>repo: game, roster, plate appearances before the date
  page->>grid: relievers, hitters, plates
  grid-->>page: estimate, PA, confidence, tooltip
```

```mermaid
sequenceDiagram
  participant cli as pnpm backtest
  participant gen as generateSeason
  participant score as scoreSeason
  cli->>gen: seed 20231209
  gen-->>cli: plate appearances
  cli->>score: rows
  score-->>cli: log loss, Brier, calibration, scorecard
```

```ts
syncTeamRoster(input: { date: string; rosterType: "active" | "40Man"; team: Team; client: MlbClient; cache: CacheStore; writer: StatsWriter }): Promise<void>
```

The roster URL goes through `MlbClient`. People URLs are read from `cache` only, so a miss does not become a live request. `stintsFromHistory` in `api/src/ingest/stints.ts` sorts stored snapshots by date and folds `applySnapshot` once. `syncRoster` saves the snapshot, then replaces that roster type's stints with the fold. `optionState(code)` in `api/src/domain/option.ts` maps the status code.

```ts
checkDataset(data: Dataset): IntegrityFailure[]
renderFailures(failures: readonly IntegrityFailure[]): string
```

`pnpm integrity` prints that table. Exit code 0 means no rows. `fixtures/integrity/corrupt.json` is the planted failure. When `DATABASE_URL` is set, `checkDatabase(pool)` adds the same classes of failure from Postgres: a season outside 2023-2025, a duplicate `game_pk`, a game without two teams, an appearance or pitch with no parent, a negative count, and overlapping stints.

```ts
backfill(input: { from: string; to: string; client: MlbClient; cache: CacheStore; writer: StatsWriter; live: boolean; finishedAt: string }): Promise<{ ingested: string[]; skipped: string[] }>
refresh(input: { date: string; client: MlbClient; cache: CacheStore; writer: StatsWriter; live: boolean; finishedAt: string }): Promise<{ ingested: string[]; skipped: string[] }>
recordRun(run: { kind: string; fromDate: string; toDate: string; finishedAt: string }): Promise<void>
```

`openIngestClient({ live })` layers `FixtureStore` over `DiskCache`. `live: false` uses a transport that throws, and a date with no cached schedule is skipped before that throw. `refresh` also loads the previous day when `assertCalendarDate` accepts it.

A failed live `get` still retries only HTTP 408, 429, 5xx, and `TimeoutError`. Other network errors are not retried. That matches the Phase 0 backoff rule.

## Date-range ingest

```mermaid
sequenceDiagram
  participant cli as backfill
  participant cache as FixtureStore then DiskCache
  participant client as MlbClient
  participant writer as PostgresWriter
  cli->>cache: schedule URL for the date
  alt cached
    cli->>client: ingestDate
    client->>cache: schedule, boxscore, live feed
    client->>writer: writeBatch
    writer->>writer: upsert on natural keys
  else not cached and live is off
    cli->>cli: skip the date
  end
  cli->>writer: recordRun finished_at
```

## Refresh

```mermaid
sequenceDiagram
  participant cli as refresh
  participant client as MlbClient
  participant writer as PostgresWriter
  cli->>cli: date and the day before, if that day is in 2023-2025
  cli->>client: ingestDate for each cached date
  client->>writer: writeBatch
  cli->>writer: recordRun with a later finished_at
```

## Record a date

```mermaid
sequenceDiagram
  participant cli as fixtures:record
  participant client as MlbClient
  participant cache as DiskCache
  participant mlb as MLB Stats API
  cli->>client: get(schedule url)
  client->>cache: get(url)
  alt miss
    client->>mlb: one request, after the spacing wait
    mlb-->>client: status and body
    client->>cache: put on 2xx when the body is valid JSON or text/plain
  else hit
    cache-->>client: body, zero transport calls
  end
  client-->>cli: schedule
  cli->>client: box score, live feed, active roster
```

## Serve from fixtures

```mermaid
sequenceDiagram
  participant http as HTTP
  participant yoga as GraphQL Yoga
  participant repo as FixtureRepository
  participant disk as fixtures/
  http->>yoga: query
  yoga->>repo: listGamesByDate
  note over repo: hashes were checked once, in the constructor
  repo->>disk: read the already loaded sample
  disk-->>repo: dataset
  repo-->>yoga: games
  yoga-->>http: data, no network
```

## Availability

```typescript
evaluateAvailability(appearances: readonly EngineAppearance[], asOf: AsOf, rules: Rules, options?: { sameDayOrder?: "conservative" | "strict" }): Availability
countsBefore(row: EngineAppearance, asOf: AsOf, sameDayOrder: "conservative" | "strict"): boolean
```

`EngineAppearance` is `{ id, gamePk, date, pitches, battersFaced, isStarter, startTimeUtc? }`. `date` is the venue-local rest date, `YYYY-MM-DD`. `AsOf` is `{ date, gamePk?, startTimeUtc? }`.

`venueLocalDate(instantUtc, timeZone)` returns that calendar date. `restDate({ startUtc, endUtc, timeZone, resumedOn? })` returns `resumedOn` when it is set, otherwise the venue-local date of `startUtc`. `endUtc` does not change the result.

`calendarDaysBetween(earlier, later)` is the whole-day gap. Days of rest are `max(0, calendarDaysBetween(last, asOf) - 1)`, or null when nothing counts. Counted appearances have `date < asOf.date`, or the same date when the appearance is not the as-of `gamePk`. A strictly earlier start is "pitched earlier today". A missing start time, or equal start times, still counts, with reason `pitched in another game today, start order unknown`. A strictly later start does not count.

`isShortRestStart(lastStartDate, asOfDate, rules)` is true when the gap is from 0 through `rules.shortRestDays` (3). `sampleConfidence(appearancesThisSeason, rules)` returns `low` below 5, `medium` from 5 through 14, and `high` at 15.

The result carries `state`, `daysRest`, `lastAppearance`, the four window totals, `backToBack`, `reasons`, `ruleIds` in the same order as `reasons`, `appearanceIds` for each total, and `completeness`. A window total is the sum of the known counts. It is null when a count is missing and that known sum does not already cross the window's cutoff. A known sum that does cross is published and the cutoff still fires. Empty windows are 0. `api/src/rules/` does not import `fs`, `net`, `pg`, or `Date.now`.

```typescript
parseRules(input: unknown): Rules
assumptionLines(rules: Rules): string[]
boardRows(pitchers: readonly BoardPitcher[], asOf: AsOf, rules: Rules, options?: { sameDayOrder?: "conservative" | "strict" }): BoardRow[]
```

`BoardPitcher` is `{ personId, name, onActiveRoster, seasonAppearances, appearances }`. `role` and `lastStartDate` are optional and unused. A starter is any appearance with `isStarter`, and `boardRows` lists that pitcher only when the last start is short rest. A pitcher with no start is listed. `parseRules` throws `RulesError` on a missing field and on an unknown key. The Next footer in `web/app/footer.tsx` renders `assumptionLines(defaultRules)` and the copyright file. `web/lib/files.ts` reads that file and `docs/glossary.md` from the repo root, one directory above `web/`.

```typescript
gameDayHeader(clubId: number, games: readonly HeaderGame[]): HeaderView
```

`HeaderView` is `no-game`, `doubleheader`, `tbd`, `postponed`, or `scheduled`. A doubleheader is two games whose `doubleheaderFlag` is `Y` or `S`, ordered by first pitch, then `gamePk`. If every leg is postponed or cancelled, the kind is `postponed`. One postponed or cancelled leg stays on the doubleheader and the page still shows that leg's opponent, probables or TBD, park, first pitch, and `gamePk`. `firstPitchLabel` formats `startTimeUtc` in `America/New_York` and appends `ET`. The page reads games through `StatsRepository` and takes `?date=`. An omitted date is 2024-07-02. A malformed date is a 400. A real date with no games, including a date outside 2023-2025, says `No games on <date>`.

```typescript
freshness({ generatedAt, now, scheduleHours?, rosterHours? }): Freshness
```

`/board` loads the active roster and appearances through `StatsRepository`, then calls `boardRows` and `refreshBanner`. The stamp is the latest `ingest_runs` row plus the newest `status = ok` row. `refreshBanner({ now, lastOkAt, latestFailed, staleHours? })` is null when there has never been an ok run and the latest run did not fail, and null while the last ok run is inside 36 hours. When there has never been an ok run and the latest run failed, it says `data last refreshed never, refresh failing`. When the last ok run is older than 36 hours and the latest run failed, it says `data last refreshed <timestamp ET>, refresh failing`. Otherwise, past 36 hours, it says `data may be stale`. `freshness({ generatedAt, now, scheduleHours?, rosterHours? })` still computes the 2-hour schedule window and the 3-hour roster window. The board does not render that string.

```ts
runNightly({ clock, source, runs, alerts }): Promise<{ date, runId, status }>
evaluateAlerts(now, signals, openRules): AlertTransition[]
commitAlerts(alerts, transitions): Promise<void>
yesterdayEt(now): string
```

`RefreshSource.run(date)` returns `{ rows }`. The nightly command passes a writer that skips `recordRun`, so the nightly row is the only new `ingest_runs` row. `commitAlerts` applies the transitions and, when `ALERT_WEBHOOK_URL` is set, posts each one.

```mermaid
sequenceDiagram
  participant client
  participant http as Node HTTP server
  participant mw as middleware
  participant page as route
  participant pool as shared pg pool
  client->>http: GET /board, x-request-id or none
  http->>mw: request
  mw->>page: x-request-id on the forwarded request and the response
  page->>pool: SQL prefixed with /* rid=id */
  http-->>client: status, x-request-id, one latency sample
```

```mermaid
sequenceDiagram
  participant route as route or page
  participant hook as onRequestError
  participant errors as errors table
  participant tick as ticker or alerts:check
  participant alerts as alerts table
  participant hookwh as ALERT_WEBHOOK_URL
  route-->>hook: unhandled throw
  hook->>errors: route template, release, request id, scrubbed message
  tick->>alerts: evaluateOps then commitAlerts
  alt ALERT_WEBHOOK_URL set
    tick->>hookwh: {rule, state, at, detail} once per transition
  end
```

```mermaid
sequenceDiagram
  participant page as browser
  participant event as POST /api/event
  participant store as events
  participant ops as /ops
  page->>event: sendBeacon name and allowlisted props
  alt DNT or Sec-GPC
    event-->>page: 204, nothing stored
  else allowed
    event->>store: id, name, at, props
    ops->>store: last 7 days
    ops-->>page: daily counts and step ratios
  end
```

```ts
nearestRank(samples, percentile): number
scrubMessage(message): string
acceptRequestId(inbound): string
routeTemplate(pathname): string
evaluateOps({ clock, errors, metrics, runs, alerts }): Promise<AlertSignal[]>
renderOps({ errors, metrics, ingest, signals, alerts }): string
prefixSql(text): string
```

`nearestRank` sorts, then takes the 1-based index `ceil(percentile / 100 * n)`. `routeTemplate` returns one template from the `web/app` list, or `other`. `evaluateOps` flushes the in-memory samples, prunes, and passes the signals through `evaluateAlerts` and `commitAlerts`. A webhook post aborts after 3 seconds. A failure is logged as the rule and state and retried on a later tick, at most 3 times. `register()` starts one ticker that calls it. `onRequestError` stores an unhandled throw. `POST /api/client-error` uses the report body cap, origin check, and the same hashed per-client and global caps as reports. 204 on success. `GET /ops` is 404 without the admin token and does not apply alerts. `GET /api/boom` is 404 unless `DUGOUT_TEST_ROUTES` is `1`, where it throws.

```ts
parseEvent(body): { ok: true, event } | { ok: false, error }
acceptEvent({ request, store, limiter, clock? }): Promise<{ status, error? }>
funnel(events, days, now): { daily, ratios }
```

`parseEvent` returns 400 for an unknown name or a prop key that is not on that event's allowlist. `acceptEvent` returns 204 for `DNT: 1` and `Sec-GPC: 1` before it reads the body. The rate-limit key is the sha256 of the client address, the same hash the report path uses. The raw address is not kept. `funnel` counts the five steps per calendar day and divides each step by the one before it over that window. A zero denominator is null. A starter is a pitcher with `isStarter` on a counted appearance. A starter is listed only on short rest. The live board counts any start on or before the as-of date, including an unknown or equal same-day start. The scorecard passes `sameDayOrder: "strict"`, so membership uses `countsBefore`: a same-day start counts only when its start time is known and strictly earlier. A start after the as-of date does not change who is listed.

```typescript
traceAppearances(pitcher: BoardPitcher, ids: readonly number[]): TraceHit[]
```

`TraceHit` carries `gamedayUrl` (`https://www.mlb.com/gameday/<gamePk>`) and `appUrl` (`/game/<gamePk>`). A missing id throws. The drawer is a client `<dialog>` opened from a numeric cell or an `incomplete` cell. It lists each appearance's pitches and batters faced. A negative or non-integer count is shown as incomplete and is not added. The total line is the published cell: a number when that cell is a number, and `Total <metric> incomplete` when the cell is incomplete. The days-of-rest drawer names the last counted appearance and says `last pitched <date>, <n> days of rest`, not a pitch total. `/game/[gamePk]` lists appearances from `StatsRepository.listAppearances` and does not fetch MLB. A `gamePk` that is not a positive safe integer is a 404.

```mermaid
sequenceDiagram
  participant browser
  participant page as board page
  participant rules
  browser->>page: GET /board
  page->>rules: boardRows then traceAppearances
  rules-->>page: rows and hits
  page-->>browser: table
  browser->>browser: click a numeric cell
  browser->>browser: dialog lists hits and gameday links
```

## What changed

```typescript
previousClubDate(games, clubId, today): string | null
diffBoards({ today, previous, added, removed }): ChangeRow[]
activeRosterDelta(previous, today, names): { added, removed }
```

`previousClubDate` returns the latest club game before `today` whose status does not contain `postpon` or `cancel`, and it skips `confidencePadding` games. It compares calendar dates, so a same-day game is not a previous date. `diffBoards` puts a state improvement in `more` and a worsening in `less`. The reason is the rule text that was added or dropped. Roster adds and removes are `roster`, and those person ids are left out of the state buckets. `/board` renders the three lists above the table.

## Scorecard

```typescript
classifyOutcome({ state, completeness, appeared }): "hit" | "miss" | "unjudged" | "incomplete"
rulesHash(rules: Rules): string
scorePitcherGame({ pitcher, game, appeared, rules }): ScorecardEntry
scoreRange(repo, { clubId, from, to, rules }): Promise<ScorecardEntry[]>
rollup(entries, { from, to, rulesHash }): ScorecardReport
canonicalScorecard(report): string
loadClubPitchers(repo, clubId, asOf): Promise<BoardPitcher[]>
```

`scoreRange` loads club games with `listTeamGames(teamId, from, to)` and keeps games whose status contains `final`. For each game it loads the active roster through `loadClubPitchers`, the same population as `boardRows`, and calls `scorePitcherGame`. `drivingRule` is null for Available and otherwise `ruleIds[0]`. `rulesHash` is the SHA-256 of `JSON.stringify(rules, sortedKeys)`. `canonicalScorecard` sorts keys and writes accuracy with three decimal places. `upsertScorecard` inserts on `(game_pk, person_id, rules_hash)` and updates the other columns. A second call with the same hash does not add rows.

`pnpm scorecard --from <date> --to <date>` reads Postgres, upserts, and writes `results/scorecard-p3.json`. `/scorecard` and `/scorecard/game/[gamePk]` call `scoreRange` again. They do not read `scorecard_entries`.

```mermaid
sequenceDiagram
  participant cli as pnpm scorecard
  participant repo as StatsRepository
  participant rules as scoreRange
  participant table as scorecard_entries
  cli->>repo: listTeamGames and roster
  repo-->>rules: games, pitchers, appearances
  rules-->>cli: entries
  cli->>table: upsert on game, person, rules hash
  cli->>cli: write results/scorecard-p3.json
```

## Board read

`/board` calls `loadClubPitchers` with source `board`, which reads `listBoardAppearances` from the `board_appearances` materialized view. People and pitches for that page are `listPeople` and `listPitchesFor`. The page keeps the computed model until `board_appearances.refreshed_at` changes. That stamp is read with the rows. Middleware calls `visitorAllowed` before the page. The default cap is 10000 requests per visitor per minute, per process. On Vercel the visitor key is `x-vercel-forwarded-for` then `x-forwarded-for` (Vercel overwrites both). Outside Vercel it is the socket address.

## Reports

```typescript
clientKey(headers: Headers, env?: NodeJS.ProcessEnv, socketAddress?: string | null): string
originAllowed(origin, { url, headers }, env?): boolean
readReportBody(request): Promise<{ ok: true, body } | { ok: false, status, error }>
submitReport({ body, clientKey, now, store, lookup, limiter }): Promise<{ status, report?, error? }>
lookupCell(repo, cellPath): Promise<string | null>
tokenMatches(expected: string | undefined, presented: string | null): boolean
escapeText(value: string): string
```

`clientKey` delegates to `platformClientKey`. On Vercel it uses the first `x-vercel-forwarded-for` entry, then `x-forwarded-for`, then `"anon"`. Outside Vercel it uses the socket address, then `"anon"`. It does not read `x-real-ip`. `originAllowed` is an exact compare with `SITE_ORIGIN` when that env is set. When `SITE_ORIGIN` is unset, the origin host must equal the `Host` header and its scheme is http or https. It does not read `x-forwarded-host` or `x-forwarded-proto`. `readReportBody` enforces the content type, origin, and 4096-byte cap before `submitReport`. `lookupCell` rebuilds the board for the date in the path and returns the rendered label, or null. A failed lookup does not call the limiter.

| Status | When |
| --- | --- |
| 201 | The cell is on the board. The body is `{ cellPath, createdAt }`. |
| 400 | The path is unknown, the note is not text, the note is longer than 500 characters, or `content-length` does not match the bytes read. These do not count toward the cap. |
| 403 | `Origin` is present and `originAllowed` is false. |
| 413 | `content-length` is over 4096, or the stream exceeds 4096. |
| 415 | The media type, before `;`, is not exactly `application/json`. `application/json; charset=utf-8` is accepted. |
| 429 | This client key already stored 10 reports in the past hour, or the process already stored 100. |

`/admin/reports` lists the rows. `tokenMatches` uses `timingSafeEqual` on equal-length buffers. A missing, empty, wrong, or unset token is 404. The note is rendered as text.

```mermaid
sequenceDiagram
  participant browser
  participant route as POST /api/report
  participant rules as lookupCell
  participant store as reports
  browser->>route: cellPath and optional note
  route->>rules: rebuild the board cell
  rules-->>route: value shown, or null
  route->>store: insert id, path, note, value, time
  route-->>browser: 201, 400, 403, 413, 415, or 429
```

## How this is computed

```typescript
howText(rules: Rules): string
```

`/how` splits that string into paragraphs. `BOARD_FIELDS` is the board's column headers and the list the coverage test checks.

## GraphQL

Query fields: `health`, `dataVersion`, `teams`, `game(gamePk)`, `games(date)`. There is no mutation type.

Error `extensions.code` values:

| Code | When |
| --- | --- |
| `QUERY_DEPTH_EXCEEDED` | Depth over 6 |
| `QUERY_COST_EXCEEDED` | Field cost over 80 |
| `ROW_CAP_EXCEEDED` | A capped list is over its cap. Games on a date cap at 200. |
| `STATEMENT_TIMEOUT` | Postgres cancels the query (`57014`). The pool sets `statement_timeout` to 3000 ms. |
| `BAD_INPUT` | `games.date` is not a real calendar day in 2023 through 2025. |

`/healthz` returns `{ "status": "ok" }` with HTTP 200 when `ping` is ok, and `{ "status": "down" }` with HTTP 503 otherwise.

## Idempotency

`DiskCache.put` replaces the manifest entry for that URL. Running it twice leaves the same body. A failed manifest write re-reads the published manifest and deletes a body file only when no published entry names that hash. `migrate` records `schema_migrations` in the same transaction as the SQL, so a crash rolls the version back with the DDL. `recordDate` on a warm cache issues no new requests. `writeBatch` and `syncRoster` can run twice. The second run keeps the same checksum for an unchanged feed, and it updates a changed pitch count without a second appearance row. `recordRun` inserts a new `ingest_runs` row, so `max(finished_at)` moves forward.

## Tests

| Behavior | Test |
| --- | --- |
| Spacing, backoff, give up, cache hit | `api/test/mlb-client.test.ts` |
| Hash mismatch and missing fixture | `api/test/fixture-loader.test.ts` |
| Season window and a repeated record | `api/test/record.test.ts` |
| Same reads on fixtures and Postgres | `api/test/reads.test.ts`, `api/test/postgres.integration.test.ts` |
| Depth, cost, row cap, no mutations | `api/test/guards.test.ts` |
| Migration up, down, up. `/healthz`. Statement timeout. Season check | `api/test/postgres.integration.test.ts` |
| No LLM SDK, fixture cap, raw cache untracked, no private keys | `api/test/policy.test.ts` |
| `fetch` throws during tests | `api/test/policy.test.ts` and `api/test/setup.ts` |
| Rate math and split filters kept from c1 | `api/test/rates.test.ts`, `api/test/filter.property.test.ts` |
| Deliberate type error fails `tsc` | `pnpm prove:broken-type` |
| Availability cases, properties, and a pure rules module | `api/test/availability.test.ts` |
| Rules validation, footer lines, and one cutoff changing one board row | `api/test/rules-config.test.ts` |
| Footer notice matches the copyright fixture | `web/test/footer.test.tsx` |
| Four game-day header states | `api/test/header.test.ts`, `web/test/header.test.tsx` |
| Doubleheader page in Chromium | `web/e2e/header.spec.ts` |
| Freshness windows and the board page order | `api/test/freshness.test.ts`, `web/e2e/board.spec.ts` |
