import type { OptionState } from "./option.js";
import type { StoredPlateAppearance } from "./plate.js";

export type Hand = "L" | "R" | "S";

export type Team = {
  id: number;
  abbreviation: string;
  league: string;
  division: string;
};

export type Person = {
  id: number;
  fullName: string;
  bats: Hand | null;
  throws: Hand | null;
  primaryPosition: string | null;
  debut: string | null;
};

export type Game = {
  gamePk: number;
  officialDate: string;
  season: number;
  gameType: string;
  homeTeamId: number;
  awayTeamId: number;
  startTimeUtc: string | null;
  venueId: number | null;
  venueName: string | null;
  homeProbableId: number | null;
  awayProbableId: number | null;
  status: string;
  doubleheaderFlag: string;
  resumedFromPk: number | null;
  confidencePadding?: boolean;
};

export type Appearance = {
  id: number;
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

export type RosterStint = {
  id: number;
  personId: number;
  teamId: number;
  fromDate: string;
  toDate: string | null;
  rosterType: string;
  position: string;
  statusCode: string | null;
  statusDescription: string | null;
  optionState: OptionState;
};

export type Pitch = {
  appearanceId: number;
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

export type Dataset = {
  dataVersion: string | null;
  teams: Team[];
  people: Person[];
  games: Game[];
  appearances: Appearance[];
  rosterStints: RosterStint[];
  pitches: Pitch[];
  plateAppearances: StoredPlateAppearance[];
};
