import type { BattedSide } from "../domain/plate.js";
import type { Game, Person, Team } from "../domain/types.js";
import type { RosterSnapshot } from "../ingest/stints.js";

export type AppearanceWrite = {
  gamePk: number;
  personId: number;
  teamId: number;
  sequence: number;
  isStarter: boolean;
  innings: string | null;
  battersFaced: number | null;
  pitches: number | null;
  runs: number | null;
  earnedRuns: number | null;
};

export type PitchWrite = {
  gamePk: number;
  personId: number;
  pitchNumber: number;
  isPitch: boolean;
  pitchType: string | null;
  velocity: string | null;
  spinRate: number | null;
  zone: number | null;
  result: string | null;
  balls: number | null;
  strikes: number | null;
};

export type PlateAppearanceWrite = {
  gamePk: number;
  atBatIndex: number;
  batterId: number;
  pitcherId: number;
  batSide: BattedSide;
  pitchHand: BattedSide;
  eventType: string;
  onBase: boolean;
  countsInObp: boolean;
};

export type IngestBatch = {
  teams: Team[];
  people: Person[];
  games: Game[];
  appearances: AppearanceWrite[];
  pitches: PitchWrite[];
  plateAppearances: PlateAppearanceWrite[];
  gamesWithKnownPitches: number[];
};

export type RosterSync = {
  team: Team;
  people: Person[];
  snapshot: RosterSnapshot;
};

export type IngestRunWrite = {
  kind: string;
  fromDate: string;
  toDate: string;
  finishedAt: string;
};

export interface StatsWriter {
  writeBatch(batch: IngestBatch): Promise<{ pitchesUnmatched: number }>;
  syncRoster(input: RosterSync): Promise<void>;
  recordRun(run: IngestRunWrite): Promise<void>;
}
