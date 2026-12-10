import {
  type DatedSplitInput,
  listSplitLines,
  type SplitLine,
  type SplitQuery,
} from "../domain/plate.js";
import type { Appearance, Game, Person, Pitch, RosterStint, Team } from "../domain/types.js";
import { readDataset } from "../fixtures/dataset.js";
import { isCalendarDate } from "../mlb/window.js";
import type { PitcherConstraint } from "../rules/constraint.js";
import type { AppearanceLog, IngestStamp, StatsRepository } from "./stats.js";

export class FixtureRepository implements StatsRepository {
  private readonly data: ReturnType<typeof readDataset>;

  constructor(dir: string) {
    this.data = readDataset(dir);
  }

  async ping(): Promise<"ok" | "down"> {
    return "ok";
  }

  async dataVersion(): Promise<string | null> {
    return this.data.dataVersion;
  }

  async latestIngest(): Promise<IngestStamp | null> {
    return null;
  }

  async boardViewStamp(): Promise<string | null> {
    return null;
  }

  async listTeams(): Promise<Team[]> {
    return [...this.data.teams].sort((a, b) => a.id - b.id);
  }

  async getPerson(id: number): Promise<Person | null> {
    return this.data.people.find((person) => person.id === id) ?? null;
  }

  async listPeople(ids: number[]): Promise<Person[]> {
    const wanted = new Set(ids);
    return this.data.people.filter((person) => wanted.has(person.id));
  }

  async getGame(gamePk: number): Promise<Game | null> {
    return this.data.games.find((game) => game.gamePk === gamePk) ?? null;
  }

  async listTeamGames(teamId: number, from: string, to: string): Promise<Game[]> {
    if (!isCalendarDate(from) || !isCalendarDate(to)) {
      return [];
    }
    return this.data.games
      .filter(
        (game) =>
          (game.homeTeamId === teamId || game.awayTeamId === teamId) &&
          game.officialDate >= from &&
          game.officialDate <= to,
      )
      .sort((left, right) => {
        if (left.officialDate !== right.officialDate) {
          return left.officialDate < right.officialDate ? -1 : 1;
        }
        const leftStart = left.startTimeUtc ?? "";
        const rightStart = right.startTimeUtc ?? "";
        if (leftStart !== rightStart) {
          return leftStart < rightStart ? -1 : 1;
        }
        return left.gamePk - right.gamePk;
      });
  }

  async listGamesByDate(officialDate: string): Promise<Game[]> {
    if (!isCalendarDate(officialDate)) {
      return [];
    }
    return this.data.games
      .filter((game) => game.officialDate === officialDate)
      .sort((a, b) => a.gamePk - b.gamePk);
  }

  async listAppearances(gamePk: number): Promise<Appearance[]> {
    return this.data.appearances
      .filter((row) => row.gamePk === gamePk)
      .sort((a, b) => a.sequence - b.sequence);
  }

  async listBoardAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    return this.listPersonAppearances(personIds, throughDate);
  }

  async listPersonAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    if (throughDate !== undefined && !isCalendarDate(throughDate)) {
      return [];
    }
    const wanted = new Set(personIds);
    return this.data.appearances
      .filter((row) => wanted.has(row.personId))
      .flatMap((row) => {
        const game = this.data.games.find((item) => item.gamePk === row.gamePk);
        if (!game) {
          return [];
        }
        if (throughDate !== undefined && game.officialDate > throughDate) {
          return [];
        }
        return [
          {
            ...row,
            officialDate: game.officialDate,
            startTimeUtc: game.startTimeUtc,
            season: game.season,
          },
        ];
      });
  }

  async listRosterStints(teamId: number, onDate: string): Promise<RosterStint[]> {
    if (!isCalendarDate(onDate)) {
      return [];
    }
    return this.data.rosterStints
      .filter(
        (row) =>
          row.teamId === teamId &&
          row.fromDate <= onDate &&
          (row.toDate === null || row.toDate >= onDate),
      )
      .sort((a, b) => a.personId - b.personId);
  }

  async listPlateAppearances(beforeDate?: string): Promise<DatedSplitInput[]> {
    if (beforeDate !== undefined && !isCalendarDate(beforeDate)) {
      return [];
    }
    return this.data.plateAppearances.flatMap((row) => {
      const game = this.data.games.find((item) => item.gamePk === row.gamePk);
      if (!game) {
        return [];
      }
      if (beforeDate !== undefined && game.officialDate >= beforeDate) {
        return [];
      }
      return [
        {
          batterId: row.batterId,
          pitcherId: row.pitcherId,
          batSide: row.batSide,
          pitchHand: row.pitchHand,
          season: game.season,
          officialDate: game.officialDate,
          onBase: row.onBase,
          countsInObp: row.countsInObp,
        },
      ];
    });
  }

  async listSplits(query: SplitQuery): Promise<SplitLine[]> {
    if (query.beforeDate !== undefined && !isCalendarDate(query.beforeDate)) {
      return [];
    }
    const rows = this.data.plateAppearances.flatMap((row) => {
      const game = this.data.games.find((item) => item.gamePk === row.gamePk);
      if (!game) {
        return [];
      }
      return [
        {
          batterId: row.batterId,
          pitcherId: row.pitcherId,
          batSide: row.batSide,
          pitchHand: row.pitchHand,
          season: game.season,
          officialDate: game.officialDate,
          onBase: row.onBase,
          countsInObp: row.countsInObp,
        },
      ];
    });
    return listSplitLines(rows, query);
  }

  async listConstraints(onDate: string): Promise<PitcherConstraint[]> {
    if (!isCalendarDate(onDate)) {
      return [];
    }
    return [];
  }

  async listPitches(appearanceId: number): Promise<Pitch[]> {
    return this.listPitchesFor([appearanceId]);
  }

  async listPitchesFor(appearanceIds: number[]): Promise<Pitch[]> {
    const wanted = new Set(appearanceIds);
    return this.data.pitches
      .filter((row) => wanted.has(row.appearanceId))
      .sort((a, b) => a.appearanceId - b.appearanceId || a.pitchNumber - b.pitchNumber);
  }
}
