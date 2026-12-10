import type pg from "pg";
import type { Game, Person, Team } from "../domain/types.js";
import type { RosterPlayerChange } from "../ingest/stints.js";
import { stintsFromHistory } from "../ingest/stints.js";
import type {
  AppearanceWrite,
  IngestBatch,
  IngestRunWrite,
  PitchWrite,
  PlateAppearanceWrite,
  RosterSync,
  StatsWriter,
} from "./writer.js";

export class PostgresWriter implements StatsWriter {
  constructor(
    private readonly pool: pg.Pool,
    private readonly hooks: { beforeReplaceStints?: () => Promise<void> } = {},
  ) {}

  async writeBatch(batch: IngestBatch): Promise<{ pitchesUnmatched: number }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const team of batch.teams) {
        await upsertTeam(client, team);
      }
      const people = [...batch.people].sort((left, right) => left.id - right.id);
      for (const person of people) {
        await upsertPerson(client, person);
      }
      for (const game of batch.games) {
        await upsertGame(client, game);
      }
      for (const game of batch.games) {
        if (game.resumedFromPk === null) {
          continue;
        }
        await client.query(
          `UPDATE games SET resumed_from_pk = $2
           WHERE game_pk = $1
             AND EXISTS (SELECT 1 FROM games existing WHERE existing.game_pk = $2)
             AND games.resumed_from_pk IS DISTINCT FROM $2`,
          [game.gamePk, game.resumedFromPk],
        );
      }
      for (const row of batch.appearances) {
        await upsertAppearance(client, row);
      }
      const knownPitches = new Set(batch.gamesWithKnownPitches);
      const grouped = new Map<string, PitchWrite[]>();
      for (const row of batch.appearances) {
        if (!knownPitches.has(row.gamePk)) {
          continue;
        }
        grouped.set(`${row.gamePk}:${row.personId}`, []);
      }
      let pitchesUnmatched = 0;
      for (const pitch of batch.pitches) {
        const list = grouped.get(`${pitch.gamePk}:${pitch.personId}`);
        if (!list) {
          pitchesUnmatched += 1;
          continue;
        }
        list.push(pitch);
      }
      for (const [key, list] of grouped) {
        const [gamePk, personId] = key.split(":");
        await replacePitches(client, Number(gamePk), Number(personId), list);
      }
      const plateRows = new Map<number, typeof batch.plateAppearances>();
      for (const gamePk of knownPitches) {
        plateRows.set(gamePk, []);
      }
      for (const row of batch.plateAppearances) {
        const list = plateRows.get(row.gamePk);
        if (!list) {
          continue;
        }
        list.push(row);
      }
      for (const [gamePk, rows] of plateRows) {
        await replacePlateAppearances(client, gamePk, rows);
      }
      await client.query("COMMIT");
      return { pitchesUnmatched };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async syncRoster(input: RosterSync): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtext('roster:' || $1::text || ':' || $2)),
                pg_advisory_xact_lock(hashtext('roster-type:' || $2))`,
        [String(input.snapshot.teamId), input.snapshot.rosterType],
      );
      await upsertTeam(client, input.team);
      const people = [...input.people].sort((left, right) => left.id - right.id);
      for (const person of people) {
        await upsertPerson(client, person);
      }
      await client.query(
        `INSERT INTO roster_snapshots (team_id, roster_type, snapshot_date, players)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (team_id, roster_type, snapshot_date) DO UPDATE
           SET players = EXCLUDED.players`,
        [
          input.snapshot.teamId,
          input.snapshot.rosterType,
          input.snapshot.date,
          JSON.stringify(input.snapshot.players),
        ],
      );
      const loaded = await client.query<{
        team_id: number;
        roster_type: string;
        snapshot_date: string;
        players: RosterPlayerChange[];
      }>(
        `SELECT team_id, roster_type,
                to_char(snapshot_date, 'YYYY-MM-DD') AS snapshot_date,
                players
         FROM roster_snapshots
         WHERE roster_type = $1`,
        [input.snapshot.rosterType],
      );
      if (this.hooks.beforeReplaceStints) {
        await this.hooks.beforeReplaceStints();
      }
      const next = stintsFromHistory(
        loaded.rows.map((row) => ({
          teamId: row.team_id,
          rosterType: row.roster_type,
          date: row.snapshot_date,
          players: row.players,
        })),
      );
      await client.query("DELETE FROM roster_stints WHERE roster_type = $1", [
        input.snapshot.rosterType,
      ]);
      for (const row of next) {
        await client.query(
          `INSERT INTO roster_stints (
             person_id, team_id, from_date, to_date, roster_type, position,
             status_code, status_description
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            row.personId,
            row.teamId,
            row.fromDate,
            row.toDate,
            row.rosterType,
            row.position,
            row.statusCode,
            row.statusDescription,
          ],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recordRun(run: IngestRunWrite): Promise<void> {
    await this.pool.query(
      `INSERT INTO ingest_runs (kind, from_date, to_date, finished_at, ok)
       VALUES ($1, $2, $3, $4, true)`,
      [run.kind, run.fromDate, run.toDate, run.finishedAt],
    );
  }
}

async function replacePlateAppearances(
  client: pg.PoolClient,
  gamePk: number,
  rows: PlateAppearanceWrite[],
): Promise<void> {
  await client.query("DELETE FROM plate_appearances WHERE game_pk = $1", [gamePk]);
  for (const row of rows) {
    await client.query(
      `INSERT INTO plate_appearances (
         game_pk, at_bat_index, batter_id, pitcher_id, bat_side, pitch_hand,
         event_type, on_base, counts_in_obp
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        gamePk,
        row.atBatIndex,
        row.batterId,
        row.pitcherId,
        row.batSide,
        row.pitchHand,
        row.eventType,
        row.onBase,
        row.countsInObp,
      ],
    );
  }
}

async function upsertTeam(client: pg.PoolClient, team: Team): Promise<void> {
  await client.query(
    `INSERT INTO teams (id, abbreviation, league, division)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET
       abbreviation = EXCLUDED.abbreviation,
       league = EXCLUDED.league,
       division = EXCLUDED.division
     WHERE teams.abbreviation IS DISTINCT FROM EXCLUDED.abbreviation
        OR teams.league IS DISTINCT FROM EXCLUDED.league
        OR teams.division IS DISTINCT FROM EXCLUDED.division`,
    [team.id, team.abbreviation, team.league, team.division],
  );
}

async function upsertPerson(client: pg.PoolClient, person: Person): Promise<void> {
  await client.query(
    `INSERT INTO people (id, full_name, bats, throws, primary_position, debut)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       bats = COALESCE(EXCLUDED.bats, people.bats),
       throws = COALESCE(EXCLUDED.throws, people.throws),
       primary_position = COALESCE(EXCLUDED.primary_position, people.primary_position),
       debut = COALESCE(EXCLUDED.debut, people.debut)
     WHERE people.full_name IS DISTINCT FROM EXCLUDED.full_name
        OR people.bats IS DISTINCT FROM COALESCE(EXCLUDED.bats, people.bats)
        OR people.throws IS DISTINCT FROM COALESCE(EXCLUDED.throws, people.throws)
        OR people.primary_position IS DISTINCT FROM COALESCE(EXCLUDED.primary_position, people.primary_position)
        OR people.debut IS DISTINCT FROM COALESCE(EXCLUDED.debut, people.debut)`,
    [person.id, person.fullName, person.bats, person.throws, person.primaryPosition, person.debut],
  );
}

async function upsertGame(client: pg.PoolClient, game: Game): Promise<void> {
  await client.query(
    `INSERT INTO games (
       game_pk, official_date, season, game_type, home_team_id, away_team_id,
       start_time_utc, venue_id, venue_name, home_probable_id, away_probable_id,
       status, doubleheader_flag, resumed_from_pk
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NULL)
     ON CONFLICT (game_pk) DO UPDATE SET
       official_date = EXCLUDED.official_date,
       season = EXCLUDED.season,
       game_type = EXCLUDED.game_type,
       home_team_id = EXCLUDED.home_team_id,
       away_team_id = EXCLUDED.away_team_id,
       start_time_utc = EXCLUDED.start_time_utc,
       venue_id = EXCLUDED.venue_id,
       venue_name = EXCLUDED.venue_name,
       home_probable_id = EXCLUDED.home_probable_id,
       away_probable_id = EXCLUDED.away_probable_id,
       status = EXCLUDED.status,
       doubleheader_flag = EXCLUDED.doubleheader_flag
     WHERE games.official_date IS DISTINCT FROM EXCLUDED.official_date
        OR games.season IS DISTINCT FROM EXCLUDED.season
        OR games.game_type IS DISTINCT FROM EXCLUDED.game_type
        OR games.home_team_id IS DISTINCT FROM EXCLUDED.home_team_id
        OR games.away_team_id IS DISTINCT FROM EXCLUDED.away_team_id
        OR games.start_time_utc IS DISTINCT FROM EXCLUDED.start_time_utc
        OR games.venue_id IS DISTINCT FROM EXCLUDED.venue_id
        OR games.venue_name IS DISTINCT FROM EXCLUDED.venue_name
        OR games.home_probable_id IS DISTINCT FROM EXCLUDED.home_probable_id
        OR games.away_probable_id IS DISTINCT FROM EXCLUDED.away_probable_id
        OR games.status IS DISTINCT FROM EXCLUDED.status
        OR games.doubleheader_flag IS DISTINCT FROM EXCLUDED.doubleheader_flag`,
    [
      game.gamePk,
      game.officialDate,
      game.season,
      game.gameType,
      game.homeTeamId,
      game.awayTeamId,
      game.startTimeUtc,
      game.venueId,
      game.venueName,
      game.homeProbableId,
      game.awayProbableId,
      game.status,
      game.doubleheaderFlag,
    ],
  );
}

async function upsertAppearance(client: pg.PoolClient, row: AppearanceWrite): Promise<void> {
  await client.query(
    `INSERT INTO appearances (
       game_pk, person_id, team_id, sequence, is_starter, innings,
       batters_faced, pitches, runs, earned_runs
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (game_pk, person_id) DO UPDATE SET
       team_id = EXCLUDED.team_id,
       sequence = EXCLUDED.sequence,
       is_starter = EXCLUDED.is_starter,
       innings = EXCLUDED.innings,
       batters_faced = EXCLUDED.batters_faced,
       pitches = EXCLUDED.pitches,
       runs = EXCLUDED.runs,
       earned_runs = EXCLUDED.earned_runs
     WHERE appearances.team_id IS DISTINCT FROM EXCLUDED.team_id
        OR appearances.sequence IS DISTINCT FROM EXCLUDED.sequence
        OR appearances.is_starter IS DISTINCT FROM EXCLUDED.is_starter
        OR appearances.innings IS DISTINCT FROM EXCLUDED.innings
        OR appearances.batters_faced IS DISTINCT FROM EXCLUDED.batters_faced
        OR appearances.pitches IS DISTINCT FROM EXCLUDED.pitches
        OR appearances.runs IS DISTINCT FROM EXCLUDED.runs
        OR appearances.earned_runs IS DISTINCT FROM EXCLUDED.earned_runs`,
    [
      row.gamePk,
      row.personId,
      row.teamId,
      row.sequence,
      row.isStarter,
      row.innings,
      row.battersFaced,
      row.pitches,
      row.runs,
      row.earnedRuns,
    ],
  );
}

async function replacePitches(
  client: pg.PoolClient,
  gamePk: number,
  personId: number,
  pitches: PitchWrite[],
): Promise<void> {
  const found = await client.query<{ id: number }>(
    "SELECT id FROM appearances WHERE game_pk = $1 AND person_id = $2 LIMIT 1",
    [gamePk, personId],
  );
  const appearanceId = found.rows[0]?.id;
  if (appearanceId === undefined) {
    throw new Error(`appearance ${gamePk}/${personId} was not written`);
  }
  const numbers = pitches.map((pitch) => pitch.pitchNumber);
  await client.query(
    "DELETE FROM pitches WHERE appearance_id = $1 AND NOT (pitch_number = ANY($2::int[]))",
    [appearanceId, numbers],
  );
  for (const pitch of pitches) {
    await client.query(
      `INSERT INTO pitches (
         appearance_id, pitch_number, is_pitch, pitch_type, velocity, spin_rate,
         zone, result, balls, strikes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (appearance_id, pitch_number) DO UPDATE SET
         is_pitch = EXCLUDED.is_pitch,
         pitch_type = EXCLUDED.pitch_type,
         velocity = EXCLUDED.velocity,
         spin_rate = EXCLUDED.spin_rate,
         zone = EXCLUDED.zone,
         result = EXCLUDED.result,
         balls = EXCLUDED.balls,
         strikes = EXCLUDED.strikes
       WHERE pitches.is_pitch IS DISTINCT FROM EXCLUDED.is_pitch
          OR pitches.pitch_type IS DISTINCT FROM EXCLUDED.pitch_type
          OR pitches.velocity IS DISTINCT FROM EXCLUDED.velocity
          OR pitches.spin_rate IS DISTINCT FROM EXCLUDED.spin_rate
          OR pitches.zone IS DISTINCT FROM EXCLUDED.zone
          OR pitches.result IS DISTINCT FROM EXCLUDED.result
          OR pitches.balls IS DISTINCT FROM EXCLUDED.balls
          OR pitches.strikes IS DISTINCT FROM EXCLUDED.strikes`,
      [
        appearanceId,
        pitch.pitchNumber,
        pitch.isPitch,
        pitch.pitchType,
        pitch.velocity,
        pitch.spinRate,
        pitch.zone,
        pitch.result,
        pitch.balls,
        pitch.strikes,
      ],
    );
  }
}
