import { type BattedSide, classifyEvent } from "../domain/plate.js";
import type { Hand, Person } from "../domain/types.js";
import { isRecord } from "../json.js";
import { assertSeasonYear } from "../mlb/window.js";

export class IngestShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestShapeError";
  }
}

export type ParsedTeam = {
  id: number;
  name: string | null;
  abbreviation: string | null;
  league: string | null;
  division: string | null;
};

export type ParsedGame = {
  gamePk: number;
  officialDate: string;
  season: number;
  gameType: string;
  home: ParsedTeam;
  away: ParsedTeam;
  startTimeUtc: string | null;
  venueId: number | null;
  venueName: string | null;
  homeProbableId: number | null;
  awayProbableId: number | null;
  status: string;
  doubleheaderFlag: string;
  gameNumber: number;
  resumedFromPk: number | null;
};

export type ParsedAppearance = {
  personId: number;
  fullName: string;
  teamId: number;
  sequence: number;
  isStarter: boolean;
  innings: string | null;
  battersFaced: number | null;
  pitches: number | null;
  runs: number | null;
  earnedRuns: number | null;
  primaryPosition: string | null;
};

export type ParsedPitch = {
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

export function parseSchedule(body: Uint8Array): ParsedGame[] {
  const parsed = decode(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.dates)) {
    return [];
  }
  const games: ParsedGame[] = [];
  for (const date of parsed.dates) {
    if (!isRecord(date) || !Array.isArray(date.games)) {
      continue;
    }
    for (const game of date.games) {
      const row = readScheduleGame(game);
      if (row) {
        games.push(row);
      }
    }
  }
  return games;
}

export function parseBoxscore(body: Uint8Array): {
  teams: ParsedTeam[];
  appearances: ParsedAppearance[];
} {
  const parsed = decode(body);
  if (!isRecord(parsed) || !isRecord(parsed.teams)) {
    return { teams: [], appearances: [] };
  }
  const teams: ParsedTeam[] = [];
  const appearances: ParsedAppearance[] = [];
  let sequence = 1;
  for (const sideName of ["away", "home"] as const) {
    const side = parsed.teams[sideName];
    if (!isRecord(side)) {
      continue;
    }
    const team = readTeam(side.team);
    if (!team) {
      continue;
    }
    teams.push(team);
    if (!Array.isArray(side.pitchers) || !isRecord(side.players)) {
      continue;
    }
    for (const pitcherId of side.pitchers) {
      if (typeof pitcherId !== "number") {
        continue;
      }
      const player = side.players[`ID${pitcherId}`];
      const appearance = readAppearance(player, team.id, sequence);
      if (!appearance) {
        continue;
      }
      appearances.push(appearance);
      sequence += 1;
    }
  }
  return { teams, appearances };
}

export type ParsedRosterPlayer = {
  personId: number;
  fullName: string;
  position: string;
  statusCode: string | null;
  statusDescription: string | null;
  bats: Hand | null;
  throws: Hand | null;
  primaryPosition: string | null;
  debut: string | null;
};

export function parseRoster(body: Uint8Array): ParsedRosterPlayer[] {
  const parsed = decode(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.roster)) {
    return [];
  }
  const players: ParsedRosterPlayer[] = [];
  for (const row of parsed.roster) {
    if (!isRecord(row) || !isRecord(row.person) || typeof row.person.id !== "number") {
      continue;
    }
    if (!isRecord(row.position) || typeof row.position.abbreviation !== "string") {
      throw new IngestShapeError(`roster person ${row.person.id} is missing a position`);
    }
    const status = isRecord(row.status) ? row.status : null;
    const position = row.position.abbreviation;
    players.push({
      personId: row.person.id,
      fullName: text(row.person.fullName) ?? `Person ${row.person.id}`,
      position,
      statusCode: status ? text(status.code) : null,
      statusDescription: status ? text(status.description) : null,
      bats: hand(isRecord(row.person.batSide) ? row.person.batSide.code : null),
      throws: hand(isRecord(row.person.pitchHand) ? row.person.pitchHand.code : null),
      primaryPosition: position,
      debut: null,
    });
  }
  return players;
}

export function parsePeople(body: Uint8Array): Person[] {
  const parsed = decode(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.people)) {
    return [];
  }
  const people: Person[] = [];
  for (const row of parsed.people) {
    if (!isRecord(row) || typeof row.id !== "number") {
      continue;
    }
    const position = isRecord(row.primaryPosition) ? text(row.primaryPosition.abbreviation) : null;
    people.push({
      id: row.id,
      fullName: text(row.fullName) ?? `Person ${row.id}`,
      bats: hand(isRecord(row.batSide) ? row.batSide.code : null),
      throws: hand(isRecord(row.pitchHand) ? row.pitchHand.code : null),
      primaryPosition: position,
      debut: text(row.mlbDebutDate),
    });
  }
  return people;
}

export function parseLiveFeed(body: Uint8Array): ParsedPitch[] {
  const parsed = decode(body);
  const plays = playsOf(parsed);
  const counts = new Map<number, number>();
  const pitches: ParsedPitch[] = [];
  for (const play of plays) {
    if (!isRecord(play) || !Array.isArray(play.playEvents)) {
      continue;
    }
    const matchupPitcher = isRecord(play.matchup) ? readPersonId(play.matchup.pitcher) : null;
    for (const event of play.playEvents) {
      if (!isRecord(event) || typeof event.isPitch !== "boolean") {
        continue;
      }
      const personId = readPersonId(event.pitcher) ?? matchupPitcher;
      if (personId === null) {
        continue;
      }
      const pitchNumber = (counts.get(personId) ?? 0) + 1;
      counts.set(personId, pitchNumber);
      const pitchData = isRecord(event.pitchData) ? event.pitchData : null;
      const details = isRecord(event.details) ? event.details : null;
      const type = details && isRecord(details.type) ? details.type : null;
      const call = details && isRecord(details.call) ? details.call : null;
      const count = isRecord(event.count) ? event.count : null;
      const breaks = pitchData && isRecord(pitchData.breaks) ? pitchData.breaks : null;
      pitches.push({
        personId,
        pitchNumber,
        isPitch: event.isPitch,
        pitchType: text(type?.code),
        velocity: speed(pitchData?.startSpeed),
        spinRate: whole(breaks?.spinRate) ?? whole(pitchData?.spinRate),
        zone: whole(pitchData?.zone),
        result: text(call?.description),
        balls: whole(count?.balls),
        strikes: whole(count?.strikes),
      });
    }
  }
  return pitches;
}

export type ParsedPlateAppearance = {
  atBatIndex: number;
  batterId: number;
  batterName: string | null;
  pitcherId: number;
  pitcherName: string | null;
  batSide: BattedSide;
  pitchHand: BattedSide;
  eventType: string;
  onBase: boolean;
  countsInObp: boolean;
};

export function parsePlateAppearances(body: Uint8Array): ParsedPlateAppearance[] {
  const plays = playsOf(decode(body));
  const rows: ParsedPlateAppearance[] = [];
  const seen = new Set<number>();
  for (const play of plays) {
    if (!isRecord(play) || !isRecord(play.result)) {
      continue;
    }
    const eventType = text(play.result.eventType);
    if (!eventType) {
      continue;
    }
    const classified = classifyEvent(eventType);
    if (!classified) {
      throw new IngestShapeError(`unknown event type ${eventType}`);
    }
    if (!isRecord(play.about)) {
      throw new IngestShapeError("plate appearance is missing atBatIndex");
    }
    const atBatIndex = whole(play.about.atBatIndex);
    if (atBatIndex === null) {
      throw new IngestShapeError("plate appearance is missing atBatIndex");
    }
    if (seen.has(atBatIndex)) {
      throw new IngestShapeError(`duplicate atBatIndex ${atBatIndex}`);
    }
    seen.add(atBatIndex);
    if (!isRecord(play.matchup)) {
      throw new IngestShapeError(`plate appearance ${atBatIndex} is missing matchup`);
    }
    const batterId = readPersonId(play.matchup.batter);
    const pitcherId = readPersonId(play.matchup.pitcher);
    if (batterId === null || pitcherId === null) {
      throw new IngestShapeError(`plate appearance ${atBatIndex} is missing a player id`);
    }
    const batter = isRecord(play.matchup.batter) ? play.matchup.batter : null;
    const pitcher = isRecord(play.matchup.pitcher) ? play.matchup.pitcher : null;
    rows.push({
      atBatIndex,
      batterId,
      batterName: batter ? text(batter.fullName) : null,
      pitcherId,
      pitcherName: pitcher ? text(pitcher.fullName) : null,
      batSide: battedSide(play.matchup.batSide, atBatIndex, "bat"),
      pitchHand: battedSide(play.matchup.pitchHand, atBatIndex, "pitch"),
      eventType,
      onBase: classified.onBase,
      countsInObp: classified.countsInObp,
    });
  }
  return rows;
}

function battedSide(value: unknown, atBatIndex: number, which: string): BattedSide {
  if (!isRecord(value) || (value.code !== "L" && value.code !== "R")) {
    throw new IngestShapeError(`plate appearance ${atBatIndex} is missing the ${which} side`);
  }
  return value.code;
}

function readScheduleGame(value: unknown): ParsedGame | null {
  if (!isRecord(value) || typeof value.gamePk !== "number") {
    return null;
  }
  if (typeof value.officialDate !== "string" || typeof value.doubleHeader !== "string") {
    return null;
  }
  if (typeof value.gameType !== "string") {
    throw new IngestShapeError(`game ${value.gamePk} is missing gameType`);
  }
  if (!isRecord(value.teams)) {
    throw new IngestShapeError(`game ${value.gamePk} is missing teams`);
  }
  const home = isRecord(value.teams.home) ? readTeam(value.teams.home.team) : null;
  const away = isRecord(value.teams.away) ? readTeam(value.teams.away.team) : null;
  if (!home || !away) {
    throw new IngestShapeError(`game ${value.gamePk} is missing a team id`);
  }
  const year = Number(value.officialDate.slice(0, 4));
  assertSeasonYear(year);
  const status =
    isRecord(value.status) && typeof value.status.detailedState === "string"
      ? value.status.detailedState
      : "Unknown";
  return {
    gamePk: value.gamePk,
    officialDate: value.officialDate,
    season: year,
    gameType: value.gameType,
    home,
    away,
    startTimeUtc: text(value.gameDate),
    venueId: isRecord(value.venue) ? whole(value.venue.id) : null,
    venueName: isRecord(value.venue) ? text(value.venue.name) : null,
    homeProbableId: probableId(value.teams.home),
    awayProbableId: probableId(value.teams.away),
    status,
    doubleheaderFlag: value.doubleHeader,
    gameNumber: typeof value.gameNumber === "number" ? value.gameNumber : 1,
    resumedFromPk: whole(value.resumeGamePk),
  };
}

function probableId(value: unknown): number | null {
  if (!isRecord(value) || !isRecord(value.probablePitcher)) {
    return null;
  }
  return whole(value.probablePitcher.id);
}

function readTeam(value: unknown): ParsedTeam | null {
  if (!isRecord(value) || typeof value.id !== "number") {
    return null;
  }
  const league = isRecord(value.league) ? text(value.league.name) : text(value.league);
  const division = isRecord(value.division) ? text(value.division.name) : text(value.division);
  return {
    id: value.id,
    name: text(value.name),
    abbreviation: text(value.abbreviation),
    league,
    division,
  };
}

function readAppearance(value: unknown, teamId: number, sequence: number): ParsedAppearance | null {
  if (!isRecord(value) || !isRecord(value.person) || typeof value.person.id !== "number") {
    return null;
  }
  const pitching =
    isRecord(value.stats) && isRecord(value.stats.pitching) ? value.stats.pitching : null;
  const position = isRecord(value.position) ? text(value.position.abbreviation) : null;
  const gamesStarted = pitching ? whole(pitching.gamesStarted) : null;
  return {
    personId: value.person.id,
    fullName: text(value.person.fullName) ?? `Person ${value.person.id}`,
    teamId,
    sequence,
    isStarter: gamesStarted !== null && gamesStarted > 0,
    innings: pitching ? decimalText(pitching.inningsPitched) : null,
    battersFaced: pitching ? whole(pitching.battersFaced) : null,
    pitches: pitching ? whole(pitching.numberOfPitches) : null,
    runs: pitching ? whole(pitching.runs) : null,
    earnedRuns: pitching ? whole(pitching.earnedRuns) : null,
    primaryPosition: position,
  };
}

function playsOf(value: unknown): unknown[] {
  if (!isRecord(value) || !isRecord(value.liveData) || !isRecord(value.liveData.plays)) {
    return [];
  }
  return Array.isArray(value.liveData.plays.allPlays) ? value.liveData.plays.allPlays : [];
}

function readPersonId(value: unknown): number | null {
  if (!isRecord(value) || typeof value.id !== "number") {
    return null;
  }
  return value.id;
}

function decode(body: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(body));
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function decimalText(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function hand(value: unknown): Hand | null {
  return value === "L" || value === "R" || value === "S" ? value : null;
}

function speed(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value.toFixed(1);
}
