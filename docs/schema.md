# Schema

Generated from `db/migrations/0001_init.up.sql`, `0002_roster_status.up.sql`, and `0003_ingest_runs.up.sql`. Those SQL files are the source of truth for CHECK constraints and foreign keys. `api/src/db/schema.ts` maps the columns and indexes the query code uses. It does not restate those checks or foreign keys. Each `down.sql` reverses its own `up.sql`. `0001` was not edited. `0002` adds roster status columns. That is a deliberate contract extension for roster sync. `schema_migrations` is the runner's bookkeeping table and is not part of the model.

`games.season` is checked to 2023 through 2025. That is the product window. Person ids and team ids are the feed's ids. An appearance is unique per `(game_pk, person_id)`.

```mermaid
erDiagram
  teams ||--o{ games : "home_team_id"
  teams ||--o{ games : "away_team_id"
  games ||--o| games : "resumed_from_pk"
  people ||--o{ appearances : "person_id"
  teams ||--o{ appearances : "team_id"
  games ||--o{ appearances : "game_pk"
  people ||--o{ roster_stints : "person_id"
  teams ||--o{ roster_stints : "team_id"
  appearances ||--o{ pitches : "appearance_id"
  ingest_runs
```

## teams

| Column | Type | Key |
| --- | --- | --- |
| id | integer | primary key. MLB team id |
| abbreviation | text | not null |
| league | text | not null |
| division | text | not null |

Lookups are by primary key. No secondary index.

## people

| Column | Type | Key |
| --- | --- | --- |
| id | integer | primary key. MLB person id |
| full_name | text | not null |
| bats | text | null, or `L`, `R`, `S` |
| throws | text | null, or `L`, `R`, `S` |
| primary_position | text | null |
| debut | date | null |

## games

| Column | Type | Key |
| --- | --- | --- |
| game_pk | bigint | primary key |
| official_date | date | not null |
| season | smallint | not null, check 2023 through 2025 |
| game_type | text | not null |
| home_team_id | integer | not null, references teams |
| away_team_id | integer | not null, references teams |
| start_time_utc | timestamptz | null |
| venue_id | integer | null. No venues table in Phase 0 |
| status | text | not null |
| doubleheader_flag | text | not null. Feed values seen: `N`, `S`, `Y` |
| resumed_from_pk | bigint | null, references games |

`games_official_date_idx` on `official_date` serves `games(date)`.

## appearances

| Column | Type | Key |
| --- | --- | --- |
| id | bigint | identity primary key |
| game_pk | bigint | not null, references games |
| person_id | integer | not null, references people |
| team_id | integer | not null, references teams |
| sequence | smallint | not null |
| is_starter | boolean | not null |
| innings | numeric(4, 1) | null. Baseball innings, so `4.2` is four and two thirds |
| batters_faced | integer | null |
| pitches | integer | null |
| runs | integer | null |
| earned_runs | integer | null |

`appearances_game_person_unique` on `(game_pk, person_id)` keeps one row per person per game. `game_pk` is the leading column, so the same index serves "appearances in this game". There is no second index on `game_pk`.

## roster_stints

| Column | Type | Key |
| --- | --- | --- |
| id | bigint | identity primary key |
| person_id | integer | not null, references people |
| team_id | integer | not null, references teams |
| from_date | date | not null |
| to_date | date | null means the stint is open. Check `to_date` is null or on or after `from_date` |
| roster_type | text | not null |
| position | text | not null |
| status_code | text | null. Raw roster `status.code`. Added in `0002_roster_status` |
| status_description | text | null. Raw roster `status.description`. Added in `0002_roster_status` |

`roster_stints_team_from_idx` on `(team_id, from_date)` serves "who was on this team's roster on a date".

## pitches

| Column | Type | Key |
| --- | --- | --- |
| appearance_id | bigint | not null, references appearances |
| pitch_number | smallint | not null |
| is_pitch | boolean | not null |
| pitch_type | text | null |
| velocity | numeric(4, 1) | null |
| spin_rate | integer | null |
| zone | smallint | null |
| result | text | null |
| balls | smallint | null |
| strikes | smallint | null |

Primary key `(appearance_id, pitch_number)`. The leading column serves "pitches in this appearance". Ingest fills it from a live feed that is already cached or committed as a fixture. Phase 1 GraphQL does not expose it.

## ingest_runs

Added in `0003_ingest_runs`. One row per successful backfill or refresh.

| Column | Type | Key |
| --- | --- | --- |
| id | bigint | identity primary key |
| kind | text | not null. `backfill` or `refresh` |
| from_date | date | null |
| to_date | date | null |
| finished_at | timestamptz | not null. The freshness timestamp |
| ok | boolean | not null |

There is no secondary index. The freshness check reads `max(finished_at)`.

## Dropped from the c1 migration

`season`, `park`, `event`, `run_expectancy`, and `ingest_run` were Retrosheet shapes (`source_commit`, event files, run expectancy). Nothing in Phase 0 reads them. The recorder uses the disk cache, so `ingest_run` was not recreated. `pg_trgm` was only there for player-name search, which Phase 0 does not do.
