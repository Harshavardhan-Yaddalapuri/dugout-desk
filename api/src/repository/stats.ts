import type { DatedSplitInput, SplitLine, SplitQuery } from "../domain/plate.js";
import type { Appearance, Game, Person, Pitch, RosterStint, Team } from "../domain/types.js";
import type { PitcherConstraint } from "../rules/constraint.js";

export type AppearanceLog = Appearance & {
  officialDate: string;
  startTimeUtc: string | null;
  season: number;
  boardRefreshedAt?: string | null;
};

export type IngestStamp = {
  label: string;
  finishedAt: string;
  status: "ok" | "failed" | "running";
  lastOkAt: string | null;
};

export interface StatsRepository {
  ping(): Promise<"ok" | "down">;
  dataVersion(): Promise<string | null>;
  latestIngest(): Promise<IngestStamp | null>;
  boardViewStamp(): Promise<string | null>;
  listTeams(): Promise<Team[]>;
  getPerson(id: number): Promise<Person | null>;
  listPeople(ids: number[]): Promise<Person[]>;
  getGame(gamePk: number): Promise<Game | null>;
  listGamesByDate(officialDate: string): Promise<Game[]>;
  listTeamGames(teamId: number, from: string, to: string): Promise<Game[]>;
  listAppearances(gamePk: number): Promise<Appearance[]>;
  listPersonAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]>;
  listBoardAppearances(personIds: number[], throughDate?: string): Promise<AppearanceLog[]>;
  listRosterStints(teamId: number, onDate: string): Promise<RosterStint[]>;
  listPitches(appearanceId: number): Promise<Pitch[]>;
  listPitchesFor(appearanceIds: number[]): Promise<Pitch[]>;
  listSplits(query: SplitQuery): Promise<SplitLine[]>;
  listPlateAppearances(beforeDate?: string): Promise<DatedSplitInput[]>;
  listConstraints(onDate: string): Promise<PitcherConstraint[]>;
}
