import type { Appearance, Game, Person, Pitch, RosterStint, Team } from "../domain/types.js";

export interface StatsRepository {
  ping(): Promise<"ok" | "down">;
  dataVersion(): Promise<string | null>;
  listTeams(): Promise<Team[]>;
  getPerson(id: number): Promise<Person | null>;
  getGame(gamePk: number): Promise<Game | null>;
  listGamesByDate(officialDate: string): Promise<Game[]>;
  listAppearances(gamePk: number): Promise<Appearance[]>;
  listRosterStints(teamId: number, onDate: string): Promise<RosterStint[]>;
  listPitches(appearanceId: number): Promise<Pitch[]>;
}
