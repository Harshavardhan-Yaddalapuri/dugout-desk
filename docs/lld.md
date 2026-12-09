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
```

`FixtureRepository` calls `verifyFixtures` once, in its constructor, then serves the loaded `fixtures/sample.json` on later reads. Its data version is the dataset's `dataVersion`. `PostgresRepository` runs the same methods with Drizzle against the pool. Its data version is `max(games.official_date)`. `createRepository` selects the adapter from `DATA_MODE`. An unset or empty value means fixtures.

`pnpm codegen` prints the Pothos schema to `api/schema.graphql` and writes `api/src/generated/graphql.ts`. Later tasks use those files and do not edit them.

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

`DiskCache.put` replaces the manifest entry for that URL. Running it twice leaves the same body. `migrate` records `schema_migrations` in the same transaction as the SQL, so a crash rolls the version back with the DDL. `recordDate` on a warm cache issues no new requests.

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
