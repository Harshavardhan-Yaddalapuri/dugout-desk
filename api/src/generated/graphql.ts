export type Game = {
  awayTeam: Team;
  awayTeamId: number;
  doubleheaderFlag: string;
  gamePk: number;
  gameType: string;
  homeTeam: Team;
  homeTeamId: number;
  officialDate: string;
  resumedFromPk: number | null;
  season: number;
  startTimeUtc: string | null;
  status: string;
  venueId: number | null;
};

export type Health = {
  dataVersion: string | null;
  status: string;
};

export type Query = {
  dataVersion: string | null;
  game: Game | null;
  games: Array<Game>;
  health: Health;
  teams: Array<Team>;
};

export type QueryGameArgs = {
  gamePk: number;
};

export type QueryGamesArgs = {
  date: string;
};

export type Team = {
  abbreviation: string;
  division: string;
  id: number;
  league: string;
};
