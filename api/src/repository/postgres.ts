import { and, asc, eq, gte, inArray, isNull, lt, lte, max, or } from "drizzle-orm";
import type pg from "pg";
import { LIST_ROW_CAP } from "../config.js";
import { readBoardViewStamp } from "../db/board-view.js";
import { createDatabase, mapDatabaseError, ping } from "../db/client.js";
import {
  appearances,
  games,
  people,
  pitches,
  plateAppearances,
  rosterStints,
  teams,
} from "../db/schema.js";
import { optionState } from "../domain/option.js";
import {
  type BattedSide,
  type DatedSplitInput,
  listSplitLines,
  type SplitLine,
  type SplitQuery,
} from "../domain/plate.js";
import type { Appearance, Game, Hand, Person, Pitch, RosterStint, Team } from "../domain/types.js";
import { isCalendarDate } from "../mlb/window.js";
import type { ConstraintKind, PitcherConstraint } from "../rules/constraint.js";
import type { AppearanceLog, IngestStamp, StatsRepository } from "./stats.js";

export class PostgresRepository implements StatsRepository {
  private readonly db;

  constructor(private readonly pool: pg.Pool) {
    this.db = createDatabase(pool);
  }

  async ping(): Promise<"ok" | "down"> {
    return ping(this.pool);
  }

  async boardViewStamp(): Promise<string | null> {
    return readBoardViewStamp(this.pool);
  }

  async latestIngest(): Promise<IngestStamp | null> {
    return this.run(async () => {
      const latest = await this.pool.query<{
        kind: string;
        finished_at: Date | null;
        started_at: Date | null;
        status: "ok" | "failed" | "running";
        last_ok_at: Date | null;
      }>(
        `SELECT kind, finished_at, started_at, status,
                (SELECT max(finished_at) FROM ingest_runs
                 WHERE status = 'ok' AND finished_at IS NOT NULL) AS last_ok_at
         FROM ingest_runs
         ORDER BY COALESCE(finished_at, started_at) DESC
         LIMIT 1`,
      );
      const row = latest.rows[0];
      if (!row) {
        return null;
      }
      const when = row.finished_at ?? row.started_at;
      return {
        label: row.kind,
        finishedAt: when ? when.toISOString() : new Date(0).toISOString(),
        status: row.status,
        lastOkAt: row.last_ok_at ? row.last_ok_at.toISOString() : null,
      };
    });
  }

  async dataVersion(): Promise<string | null> {
    return this.run(async () => {
      const rows = await this.db.select({ officialDate: max(games.officialDate) }).from(games);
      return rows[0]?.officialDate ?? null;
    });
  }

  async listTeams(): Promise<Team[]> {
    return this.run(async () => {
      const rows = await this.db.select().from(teams).orderBy(asc(teams.id)).limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        id: row.id,
        abbreviation: row.abbreviation,
        league: row.league,
        division: row.division,
      }));
    });
  }

  async listPeople(ids: number[]): Promise<Person[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(people)
        .where(inArray(people.id, ids))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        id: row.id,
        fullName: row.fullName,
        bats: asHand(row.bats),
        throws: asHand(row.throws),
        primaryPosition: row.primaryPosition,
        debut: row.debut,
      }));
    });
  }

  async getPerson(id: number): Promise<Person | null> {
    return this.run(async () => {
      const rows = await this.db.select().from(people).where(eq(people.id, id)).limit(1);
      const row = rows[0];
      if (!row) {
        return null;
      }
      return {
        id: row.id,
        fullName: row.fullName,
        bats: asHand(row.bats),
        throws: asHand(row.throws),
        primaryPosition: row.primaryPosition,
        debut: row.debut,
      };
    });
  }

  async getGame(gamePk: number): Promise<Game | null> {
    return this.run(async () => {
      const rows = await this.db.select().from(games).where(eq(games.gamePk, gamePk)).limit(1);
      const row = rows[0];
      return row ? mapGame(row) : null;
    });
  }

  async listTeamGames(teamId: number, from: string, to: string): Promise<Game[]> {
    if (!isCalendarDate(from) || !isCalendarDate(to)) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(games)
        .where(
          and(
            gte(games.officialDate, from),
            lte(games.officialDate, to),
            or(eq(games.homeTeamId, teamId), eq(games.awayTeamId, teamId)),
          ),
        )
        .orderBy(asc(games.officialDate), asc(games.startTimeUtc), asc(games.gamePk))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => mapGame(row));
    });
  }

  async listGamesByDate(officialDate: string): Promise<Game[]> {
    if (!isCalendarDate(officialDate)) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(games)
        .where(eq(games.officialDate, officialDate))
        .orderBy(asc(games.gamePk))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => mapGame(row));
    });
  }

  async listAppearances(gamePk: number): Promise<Appearance[]> {
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(appearances)
        .where(eq(appearances.gamePk, gamePk))
        .orderBy(asc(appearances.sequence))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        id: row.id,
        gamePk: row.gamePk,
        personId: row.personId,
        teamId: row.teamId,
        sequence: row.sequence,
        isStarter: row.isStarter,
        innings: row.innings,
        battersFaced: row.battersFaced,
        pitches: row.pitches,
        runs: row.runs,
        earnedRuns: row.earnedRuns,
      }));
    });
  }

  async listPersonAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    if (personIds.length === 0) {
      return [];
    }
    if (throughDate !== undefined && !isCalendarDate(throughDate)) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select({
          id: appearances.id,
          gamePk: appearances.gamePk,
          personId: appearances.personId,
          teamId: appearances.teamId,
          sequence: appearances.sequence,
          isStarter: appearances.isStarter,
          innings: appearances.innings,
          battersFaced: appearances.battersFaced,
          pitches: appearances.pitches,
          runs: appearances.runs,
          earnedRuns: appearances.earnedRuns,
          officialDate: games.officialDate,
          startTimeUtc: games.startTimeUtc,
          season: games.season,
        })
        .from(appearances)
        .innerJoin(games, eq(games.gamePk, appearances.gamePk))
        .where(
          and(
            inArray(appearances.personId, personIds),
            throughDate === undefined ? undefined : lte(games.officialDate, throughDate),
          ),
        )
        .limit(LIST_ROW_CAP);
      return rows;
    });
  }

  async listBoardAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    if (personIds.length === 0) {
      return [];
    }
    if (throughDate !== undefined && !isCalendarDate(throughDate)) {
      return [];
    }
    return this.run(async () => {
      const result = await this.pool.query<{
        id: string;
        game_pk: string;
        person_id: number;
        team_id: number;
        sequence: number;
        is_starter: boolean;
        innings: string | null;
        batters_faced: number | null;
        pitches: number | null;
        runs: number | null;
        earned_runs: number | null;
        official_date: string;
        start_time_utc: string | null;
        season: number;
        refreshed_at: Date;
      }>(
        `SELECT id, game_pk, person_id, team_id, sequence, is_starter,
                innings::text AS innings, batters_faced, pitches, runs, earned_runs,
                official_date::text AS official_date, start_time_utc::text AS start_time_utc,
                season, refreshed_at
         FROM board_appearances
         WHERE person_id = ANY($1::int[])
           AND ($2::date IS NULL OR official_date <= $2::date)
         LIMIT ${LIST_ROW_CAP}`,
        [personIds, throughDate ?? null],
      );
      return result.rows.map((row) => ({
        id: Number(row.id),
        gamePk: Number(row.game_pk),
        personId: row.person_id,
        teamId: row.team_id,
        sequence: row.sequence,
        isStarter: row.is_starter,
        innings: row.innings,
        battersFaced: row.batters_faced,
        pitches: row.pitches,
        runs: row.runs,
        earnedRuns: row.earned_runs,
        officialDate: row.official_date,
        startTimeUtc: row.start_time_utc,
        season: row.season,
        boardRefreshedAt: row.refreshed_at.toISOString(),
      }));
    });
  }

  async listRosterStints(teamId: number, onDate: string): Promise<RosterStint[]> {
    if (!isCalendarDate(onDate)) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(rosterStints)
        .where(
          and(
            eq(rosterStints.teamId, teamId),
            lte(rosterStints.fromDate, onDate),
            or(isNull(rosterStints.toDate), gte(rosterStints.toDate, onDate)),
          ),
        )
        .orderBy(asc(rosterStints.personId))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        id: row.id,
        personId: row.personId,
        teamId: row.teamId,
        fromDate: row.fromDate,
        toDate: row.toDate,
        rosterType: row.rosterType,
        position: row.position,
        statusCode: row.statusCode,
        statusDescription: row.statusDescription,
        optionState: optionState(row.statusCode),
      }));
    });
  }

  async listPlateAppearances(beforeDate?: string): Promise<DatedSplitInput[]> {
    if (beforeDate !== undefined && !isCalendarDate(beforeDate)) {
      return [];
    }
    return this.run(async () => {
      const filters = beforeDate === undefined ? [] : [lt(games.officialDate, beforeDate)];
      const rows = await this.db
        .select({
          batterId: plateAppearances.batterId,
          pitcherId: plateAppearances.pitcherId,
          batSide: plateAppearances.batSide,
          pitchHand: plateAppearances.pitchHand,
          season: games.season,
          officialDate: games.officialDate,
          onBase: plateAppearances.onBase,
          countsInObp: plateAppearances.countsInObp,
        })
        .from(plateAppearances)
        .innerJoin(games, eq(games.gamePk, plateAppearances.gamePk))
        .where(filters.length === 0 ? undefined : and(...filters))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        batterId: row.batterId,
        pitcherId: row.pitcherId,
        batSide: asSide(row.batSide),
        pitchHand: asSide(row.pitchHand),
        season: row.season,
        officialDate: row.officialDate,
        onBase: row.onBase,
        countsInObp: row.countsInObp,
      }));
    });
  }

  async listSplits(query: SplitQuery): Promise<SplitLine[]> {
    if (query.personIds.length === 0) {
      return [];
    }
    if (query.beforeDate !== undefined && !isCalendarDate(query.beforeDate)) {
      return [];
    }
    return this.run(async () => {
      const subject =
        query.role === "hitter" ? plateAppearances.batterId : plateAppearances.pitcherId;
      const filters = [inArray(subject, [...query.personIds])];
      if (query.beforeDate !== undefined) {
        filters.push(lt(games.officialDate, query.beforeDate));
      }
      const rows = await this.db
        .select({
          batterId: plateAppearances.batterId,
          pitcherId: plateAppearances.pitcherId,
          batSide: plateAppearances.batSide,
          pitchHand: plateAppearances.pitchHand,
          season: games.season,
          officialDate: games.officialDate,
          onBase: plateAppearances.onBase,
          countsInObp: plateAppearances.countsInObp,
        })
        .from(plateAppearances)
        .innerJoin(games, eq(games.gamePk, plateAppearances.gamePk))
        .where(and(...filters))
        .limit(LIST_ROW_CAP);
      return listSplitLines(
        rows.map((row) => ({
          batterId: row.batterId,
          pitcherId: row.pitcherId,
          batSide: asSide(row.batSide),
          pitchHand: asSide(row.pitchHand),
          season: row.season,
          officialDate: row.officialDate,
          onBase: row.onBase,
          countsInObp: row.countsInObp,
        })),
        query,
      );
    });
  }

  async listConstraints(onDate: string): Promise<PitcherConstraint[]> {
    if (!isCalendarDate(onDate)) {
      return [];
    }
    try {
      const result = await this.pool.query<{
        id: string;
        person_id: number;
        kind: ConstraintKind;
        value: number | null;
        window_days: number | null;
        starts_on: string;
        ends_on: string | null;
        reason: string;
        source: string;
      }>(
        `SELECT id, person_id, kind, value, window_days,
                starts_on::text, ends_on::text, reason, source
         FROM pitcher_constraints
         WHERE starts_on <= $1::date AND (ends_on IS NULL OR ends_on >= $1::date)
         ORDER BY person_id, starts_on, id
         LIMIT ${LIST_ROW_CAP}`,
        [onDate],
      );
      return result.rows.map((row) => ({
        id: row.id,
        personId: row.person_id,
        kind: row.kind,
        value: row.value,
        windowDays: row.window_days,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
        reason: row.reason,
        source: row.source,
      }));
    } catch (error) {
      mapDatabaseError(error);
    }
  }

  async listPitches(appearanceId: number): Promise<Pitch[]> {
    return this.listPitchesFor([appearanceId]);
  }

  async listPitchesFor(appearanceIds: number[]): Promise<Pitch[]> {
    if (appearanceIds.length === 0) {
      return [];
    }
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(pitches)
        .where(inArray(pitches.appearanceId, appearanceIds))
        .orderBy(asc(pitches.appearanceId), asc(pitches.pitchNumber))
        .limit(LIST_ROW_CAP);
      return rows.map((row) => ({
        appearanceId: row.appearanceId,
        pitchNumber: row.pitchNumber,
        isPitch: row.isPitch,
        pitchType: row.pitchType,
        velocity: row.velocity,
        spinRate: row.spinRate,
        zone: row.zone,
        result: row.result,
        balls: row.balls,
        strikes: row.strikes,
      }));
    });
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      mapDatabaseError(error);
    }
  }
}

function mapGame(row: typeof games.$inferSelect): Game {
  return {
    gamePk: row.gamePk,
    officialDate: row.officialDate,
    season: row.season,
    gameType: row.gameType,
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    startTimeUtc: row.startTimeUtc,
    venueId: row.venueId,
    venueName: row.venueName,
    homeProbableId: row.homeProbableId,
    awayProbableId: row.awayProbableId,
    status: row.status,
    doubleheaderFlag: row.doubleheaderFlag,
    resumedFromPk: row.resumedFromPk,
    confidencePadding: row.confidencePadding,
  };
}

function asSide(value: string): BattedSide {
  if (value === "L" || value === "R") {
    return value;
  }
  throw new Error(`unexpected side ${value}`);
}

function asHand(value: string | null): Hand | null {
  if (value === null) {
    return null;
  }
  if (value === "L" || value === "R" || value === "S") {
    return value;
  }
  throw new Error(`unexpected hand ${value}`);
}
