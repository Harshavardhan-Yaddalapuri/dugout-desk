import { and, asc, eq, gte, inArray, isNull, lt, lte, max, or } from "drizzle-orm";
import type pg from "pg";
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

  async latestIngest(): Promise<IngestStamp | null> {
    return this.run(async () => {
      const latest = await this.pool.query<{
        kind: string;
        finished_at: Date | null;
        started_at: Date | null;
        status: "ok" | "failed" | "running";
      }>(
        `SELECT kind, finished_at, started_at, status
         FROM ingest_runs
         ORDER BY COALESCE(finished_at, started_at) DESC
         LIMIT 1`,
      );
      const row = latest.rows[0];
      if (!row) {
        return null;
      }
      const ok = await this.pool.query<{ finished_at: Date }>(
        `SELECT finished_at FROM ingest_runs
         WHERE status = 'ok' AND finished_at IS NOT NULL
         ORDER BY finished_at DESC
         LIMIT 1`,
      );
      const when = row.finished_at ?? row.started_at;
      return {
        label: row.kind,
        finishedAt: when ? when.toISOString() : new Date(0).toISOString(),
        status: row.status,
        lastOkAt: ok.rows[0] ? ok.rows[0].finished_at.toISOString() : null,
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
      const rows = await this.db.select().from(teams).orderBy(asc(teams.id));
      return rows.map((row) => ({
        id: row.id,
        abbreviation: row.abbreviation,
        league: row.league,
        division: row.division,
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
        .orderBy(asc(games.officialDate), asc(games.startTimeUtc), asc(games.gamePk));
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
        .orderBy(asc(games.gamePk));
      return rows.map((row) => mapGame(row));
    });
  }

  async listAppearances(gamePk: number): Promise<Appearance[]> {
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(appearances)
        .where(eq(appearances.gamePk, gamePk))
        .orderBy(asc(appearances.sequence));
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
        );
      return rows;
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
        .orderBy(asc(rosterStints.personId));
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
        .where(filters.length === 0 ? undefined : and(...filters));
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
        .where(and(...filters));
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
       ORDER BY person_id, starts_on, id`,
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
  }

  async listPitches(appearanceId: number): Promise<Pitch[]> {
    return this.run(async () => {
      const rows = await this.db
        .select()
        .from(pitches)
        .where(eq(pitches.appearanceId, appearanceId))
        .orderBy(asc(pitches.pitchNumber));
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
