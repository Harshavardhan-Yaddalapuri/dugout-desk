import { readFileSync } from "node:fs";
import path from "node:path";
import {
  type DatedSplitInput,
  listSplitLines,
  type SplitLine,
  type SplitQuery,
} from "../domain/plate.js";
import type { Appearance, Game, Person, Pitch, RosterStint, Team } from "../domain/types.js";
import { isCalendarDate } from "../mlb/window.js";
import { repoRoot } from "../paths.js";
import { isActive, type PitcherConstraint, parseConstraints } from "../rules/constraint.js";
import type { DeskCard } from "../seed/desk.js";
import type { AppearanceLog, IngestStamp, StatsRepository } from "./stats.js";

export class DeskMemoryRepository implements StatsRepository {
  constructor(private readonly card: DeskCard) {}

  async ping(): Promise<"ok" | "down"> {
    return "ok";
  }

  async dataVersion(): Promise<string | null> {
    return this.card.dataVersion;
  }

  async latestIngest(): Promise<IngestStamp | null> {
    return {
      label: this.card.dataVersion,
      finishedAt: this.card.generatedAt,
      status: "ok",
      lastOkAt: this.card.generatedAt,
    };
  }

  async boardViewStamp(): Promise<string | null> {
    return null;
  }

  async listTeams(): Promise<Team[]> {
    return [...this.card.teams].sort((left, right) => left.id - right.id);
  }

  async getPerson(id: number): Promise<Person | null> {
    return this.card.people.find((person) => person.id === id) ?? null;
  }

  async listPeople(ids: number[]): Promise<Person[]> {
    const wanted = new Set(ids);
    return this.card.people.filter((person) => wanted.has(person.id));
  }

  async getGame(gamePk: number): Promise<Game | null> {
    return this.card.games.find((game) => game.gamePk === gamePk) ?? null;
  }

  async listTeamGames(teamId: number, from: string, to: string): Promise<Game[]> {
    if (!isCalendarDate(from) || !isCalendarDate(to)) {
      return [];
    }
    return this.card.games
      .filter(
        (game) =>
          (game.homeTeamId === teamId || game.awayTeamId === teamId) &&
          game.officialDate >= from &&
          game.officialDate <= to,
      )
      .sort(byGameOrder);
  }

  async listGamesByDate(officialDate: string): Promise<Game[]> {
    if (!isCalendarDate(officialDate)) {
      return [];
    }
    return this.card.games
      .filter((game) => game.officialDate === officialDate)
      .sort((left, right) => left.gamePk - right.gamePk);
  }

  async listAppearances(gamePk: number): Promise<Appearance[]> {
    return this.card.appearances
      .filter((row) => row.gamePk === gamePk)
      .sort((left, right) => left.sequence - right.sequence);
  }

  async listBoardAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    return this.listPersonAppearances(personIds, throughDate);
  }

  async listPersonAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]> {
    if (throughDate !== undefined && !isCalendarDate(throughDate)) {
      return [];
    }
    const wanted = new Set(personIds);
    return this.card.appearances.flatMap((row) => {
      if (!wanted.has(row.personId)) {
        return [];
      }
      const game = this.card.games.find((item) => item.gamePk === row.gamePk);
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
    return this.card.rosterStints
      .filter(
        (row) =>
          row.teamId === teamId &&
          row.fromDate <= onDate &&
          (row.toDate === null || row.toDate >= onDate),
      )
      .sort((left, right) => left.personId - right.personId);
  }

  async listPlateAppearances(beforeDate?: string): Promise<DatedSplitInput[]> {
    if (beforeDate !== undefined && !isCalendarDate(beforeDate)) {
      return [];
    }
    return this.card.plateAppearances.flatMap((row) => {
      const game = this.card.games.find((item) => item.gamePk === row.gamePk);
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
    const rows = this.card.plateAppearances.flatMap((row) => {
      const game = this.card.games.find((item) => item.gamePk === row.gamePk);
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
    const file = path.join(repoRoot(), "fixtures/constraints.json");
    const rows = parseConstraints(JSON.parse(readFileSync(file, "utf8")));
    return rows.filter((row) => isActive(row, onDate));
  }

  async listPitches(appearanceId: number): Promise<Pitch[]> {
    return this.listPitchesFor([appearanceId]);
  }

  async listPitchesFor(appearanceIds: number[]): Promise<Pitch[]> {
    const wanted = new Set(appearanceIds);
    return this.card.pitches.filter((pitch) => wanted.has(pitch.appearanceId));
  }
}

function byGameOrder(left: Game, right: Game): number {
  if (left.officialDate !== right.officialDate) {
    return left.officialDate < right.officialDate ? -1 : 1;
  }
  const leftStart = left.startTimeUtc ?? "";
  const rightStart = right.startTimeUtc ?? "";
  if (leftStart !== rightStart) {
    return leftStart < rightStart ? -1 : 1;
  }
  return left.gamePk - right.gamePk;
}
