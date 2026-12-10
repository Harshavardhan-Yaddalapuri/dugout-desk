# Schema

Describes `db/migrations/0001_init.up.sql` through `0020_order_and_stamp.up.sql`. `0004_integrity.up.sql` is unchanged. Nothing generates this file. Those SQL files are the source of truth for CHECK constraints and foreign keys. `api/src/db/schema.ts` maps the columns the query code uses, including `ingest_runs` and `roster_snapshots`. The writer still inserts `ingest_runs` with SQL. Each `down.sql` reverses its own `up.sql`. `0001`, `0002`, and `0003` were not edited for the p1.1 checks. `0002` added roster status columns. `0004` adds non-negative checks, the roster overlap exclusion, and `roster_snapshots`. `schema_migrations` is the runner's bookkeeping table and is not part of the model.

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
  games ||--o{ plate_appearances : "game_pk"
  people ||--o{ plate_appearances : "batter_id"
  people ||--o{ plate_appearances : "pitcher_id"
  games ||--o{ scorecard_entries : "game_pk"
  people ||--o{ scorecard_entries : "person_id"
  reports
  teams ||--o{ roster_snapshots : "team_id"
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
| venue_id | integer | null. No venues table |
| venue_name | text | null. Park name from the schedule. Added in `0005_game_card` |
| home_probable_id | integer | null, references people. Added in `0005_game_card` |
| away_probable_id | integer | null, references people. Added in `0005_game_card` |
| status | text | not null |
| doubleheader_flag | text | not null. Feed values seen: `N`, `S`, `Y` |
| resumed_from_pk | bigint | null, references games |
| confidence_padding | boolean | not null, default false. Seed rows that exist only to fill a confidence count. `0008_confidence_padding`. The scorecard skips them |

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

Primary key `(appearance_id, pitch_number)`. The leading column serves "pitches in this appearance", which is the query `listPitches` runs for the stuff line. `velocity`, `pitch_type`, `spin_rate`, and `zone` are nullable. A missing `startSpeed` stays null and is not written as 0. Ingest fills the row from a live feed that is already cached or committed as a fixture. Phase 1 GraphQL does not expose it. No later migration adds these columns. They have been on `pitches` since `0001_init`.

## pitcher_constraints

Added in `0011_pitcher_constraints`. One row per stored override. `pnpm constraints:load <file>` upserts on `id`. There is no public write.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| person_id | integer | not null, references people |
| kind | text | not null. `pitch_cap`, `no_back_to_back`, or `max_appearances_in_days` |
| value | integer | null |
| window_days | integer | null |
| starts_on | date | not null |
| ends_on | date | null, and null or on/after starts_on |
| reason | text | not null |
| source | text | not null |

`pitcher_constraints_active_idx` on `(starts_on, ends_on)` serves the board query: rows whose `starts_on` is on or before the date and whose `ends_on` is null or on or after the date.

## ingest_runs

Added in `0003_ingest_runs`. `0012_ingest_runs` adds the nightly columns. One row per backfill, refresh, or nightly run. A running row has a null `finished_at`.

| Column | Type | Key |
| --- | --- | --- |
| id | bigint | identity primary key |
| kind | text | not null. `backfill` or `refresh` |
| from_date | date | null |
| to_date | date | null |
| finished_at | timestamptz | null while the run is still going. The freshness timestamp when `status` is `ok` |
| ok | boolean | not null. True only for `status` `ok`. Kept so the 0003 insert still applies |
| source | text | null. Nightly writes `schedule` |
| started_at | timestamptz | null on rows written before 0012 |
| status | text | not null, default `ok`. `ok`, `failed`, or `running` |
| rows | integer | null. Nightly stores how many dates the refresh ingested |
| error_class | text | null. The error name only. No response body |

`ingest_runs_finished_idx` on `finished_at` descending serves the latest run, which the banner reads to see if that run failed. `ingest_runs_ok_finished_idx` is the same order with `WHERE status = 'ok'`, which is the last successful refresh. `PostgresWriter.recordRun` still inserts with SQL and leaves `status` at the default.

## alerts

Added in `0013_alerts`. One row per time a rule starts firing. Resolving updates that row. A second evaluation while it is still firing does not insert another row.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| rule | text | not null. `refresh_failed` is the nightly rule |
| state | text | not null. `firing` or `resolved` |
| fired_at | timestamptz | not null |
| resolved_at | timestamptz | null while firing |
| detail | text | not null. No request body and no payload |
| webhook_attempts | integer | not null, default 0. Added in `0016_observe_fix`. Unused after `0018_alert_deliveries` |
| delivered_at | timestamptz | unused after `0018_alert_deliveries` |

`alerts_one_firing_idx` is unique on `rule` where `state` is `firing`, so two open rows for one rule cannot exist. `alerts_open_fired_idx` on `fired_at` descending where `state` is `firing` serves the open-alert list.

## alert_deliveries

Added in `0018_alert_deliveries`. One row per firing or resolve transition. `commitAlerts` claims a row before posting it. A resolve does not clear the firing row's delivery. Deleting the alert deletes its deliveries.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| alert_id | uuid | not null. References `alerts.id` on delete cascade |
| rule | text | not null |
| state | text | not null. `firing` or `resolved` |
| at | timestamptz | not null. The transition time |
| detail | text | not null |
| attempts | integer | not null, default 0. Stops at 3 |
| delivered_at | timestamptz | null until the post succeeds |
| claim_token | text | null when nobody holds the row |
| claimed_at | timestamptz | a claim older than 15 seconds can be taken again |
| abandoned_at | timestamptz | null until 3 failed attempts. Added in `0020_order_and_stamp`. The row is then skipped and the next transition for that rule can be claimed |

`alert_deliveries_pending_idx` is on `at` where `delivered_at` is null. A later row for the same rule is not claimed while an earlier undelivered row still has attempts left.

## errors

Added in `0014_observe`. One row per captured server or client error. The message is at most 200 characters, with emails and digits removed. There is no stack and no request body.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| at | timestamptz | not null |
| release | text | not null. `RELEASE` env, or `dev` |
| route | text | not null. Route template, not the raw query |
| error_class | text | not null. A Postgres error is `pg_` plus the SQLSTATE, with no message. Any other class is 1 to 64 letters, digits, or underscores, or else `Error` |
| message | text | not null. Empty when the class is a Postgres code. Emails removed, digits replaced, at most 200 characters |
| request_id | text | not null |
| source | text | not null, default `server`. Added in `0017_error_source`. `server` or `client`. Only `server` feeds `server_error` |

`errors_at_idx` on `at` descending serves the last-24-hour panel and the 14-day prune.

## board_appearances

Added in `0019_board_view` and rebuilt in `0020_order_and_stamp`. A materialized view of `appearances` joined to `games`, plus `refreshed_at` from the one-row `board_refresh` table. `/board` reads it. The cache key is that `refreshed_at`, which is written into the view when it is refreshed. `pnpm seed:fixtures` and `pnpm refresh:nightly` bump `board_refresh.refreshed_at` and then run `REFRESH MATERIALIZED VIEW CONCURRENTLY`. Nightly does that before the ingest run is marked ok. `board_appearances_id_idx` is unique on `id`, which concurrent refresh requires. `board_appearances_person_date_idx` is on `(person_id, official_date)`. `appearances_person_idx` on the base table is the person lookup for traces that still read `appearances`.

## board_refresh

Added in `0020_order_and_stamp`. One row (`id` is `true`). `refreshed_at` is set immediately before the view refresh, and the view copies it, so a reader of `board_appearances` sees the stamp from the same refresh as the rows.

## request_metrics

Added in `0014_observe`. One row per route per minute. Percentiles are the histogram bucket's upper edge. The process does not keep the raw samples. Rows older than 7 days are deleted in code.

| Column | Type | Key |
| --- | --- | --- |
| bucket | timestamptz | primary key with route. The start of the minute |
| route | text | primary key with bucket |
| count | integer | not null |
| error_count | integer | not null. 5xx responses |
| p50 | integer | not null. Milliseconds |
| p95 | integer | not null. Milliseconds |
| p99 | integer | not null. Milliseconds |
| histogram | jsonb | not null, default `[]`. Added in `0016_observe_fix`. Fixed bucket counts for that minute. The window p95 reads the merged counts and reports the bucket's upper edge |

`request_metrics_bucket_idx` on `bucket` descending serves the last-60-minute panel and the 7-day prune. The primary key serves the upsert for one route in one minute.

## events

Added in `0015_events`. One anonymous event. `props` holds only the allowlisted keys for that name. Rows older than 90 days are deleted when a new row is inserted.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| name | text | not null |
| at | timestamptz | not null |
| props | jsonb | not null |

`events_name_at_idx` on `(name, at)` descending serves the daily funnel counts.

`roster_stints` also has `roster_stints_no_overlap`, a `gist` exclusion on `person_id`, `roster_type`, and `daterange(from_date, COALESCE(to_date, 'infinity'::date), '[]')`, from `0004_integrity`. `appearances.pitches`, `batters_faced`, `runs`, and `earned_runs` must be null or at least 0. The same is true of `pitches.spin_rate`, `zone`, `balls`, and `strikes`.

## roster_snapshots

Added in `0004_integrity`. One row per team, roster type, and date. `syncRoster` replaces that row and rebuilds stints from every stored snapshot of the roster type, sorted by date.

| Column | Type | Key |
| --- | --- | --- |
| team_id | integer | not null, references teams. Primary key with the next two columns |
| roster_type | text | not null |
| snapshot_date | date | not null |
| players | jsonb | not null. The players on that snapshot |

## plate_appearances

Added in `0010_plate_appearances`. One row per plate appearance in a live feed. The primary key is `(game_pk, at_bat_index)`. `bat_side` and `pitch_hand` are `L` or `R`, the side the batter actually batted and the pitcher's hand. A switch hitter is not stored as `S`. `on_base` is true for a hit, a walk, or a hit by pitch. `counts_in_obp` is true when the plate appearance is in the OBP denominator. A sacrifice bunt is stored with both flags false.

`writeBatch` deletes the rows for a game whose live feed was read, then inserts the feed's rows. That is the query the primary key serves.

`listSplits` filters `batter_id` for a hitter and `pitcher_id` for a pitcher, and joins `games` for the season and the date. `plate_appearances_batter_idx` serves the hitter filter. `plate_appearances_pitcher_idx` serves the pitcher filter.

| Column | Type | Key |
| --- | --- | --- |
| game_pk | bigint | not null, references games. Primary key with at_bat_index |
| at_bat_index | integer | not null |
| batter_id | integer | not null, references people |
| pitcher_id | integer | not null, references people |
| bat_side | text | not null. `L` or `R` |
| pitch_hand | text | not null. `L` or `R` |
| event_type | text | not null |
| on_base | boolean | not null |
| counts_in_obp | boolean | not null |

## scorecard_entries

Added in `0006_scorecard`. One row per pitcher, game, and rules hash. `pnpm scorecard` recomputes the rows from games, appearances, and roster stints and upserts them. A second rules hash keeps the older rows. The pages recompute the same way and do not read this table. The table is the replay log.

| Column | Type | Key |
| --- | --- | --- |
| game_pk | bigint | not null, references games. Primary key with person_id and rules_hash |
| person_id | integer | not null, references people |
| as_of_date | date | not null. The game's official date |
| verdict | text | not null. `Available`, `Limited`, or `Down` |
| driving_rule | text | null when the verdict is Available. Otherwise the first rule id |
| appeared | boolean | not null |
| pitches | integer | null, or at least 0. Pitches in this game, not the window total |
| outcome | text | not null. `hit`, `miss`, `unjudged`, or `incomplete` |
| rules_hash | text | not null. SHA-256 of the rules object with sorted keys |

The primary key leads with `game_pk`, so one game's rows are one index range. Nothing selects this table by `as_of_date`. The pages recompute the rollup, so that column is not indexed. `0009_drop_scorecard_as_of_idx` removes the date index `0006` added.

## reports

Added in `0007_reports`. One row per wrong-number report. There is no user, IP, or user-agent column. `reports_created_at_idx` serves the admin list, newest first.

| Column | Type | Key |
| --- | --- | --- |
| id | uuid | primary key |
| cell_path | text | not null. `<date>/<personId>/<metric>` |
| note | text | null. At most 500 characters |
| value_shown | text | not null. The label on the cell |
| created_at | timestamptz | not null |

## Dropped from the c1 migration

`season`, `park`, `event`, `run_expectancy`, and `ingest_run` were Retrosheet shapes (`source_commit`, event files, run expectancy). Nothing in Phase 0 reads them. The recorder uses the disk cache, so `ingest_run` was not recreated. `pg_trgm` was only there for player-name search, which Phase 0 does not do.
