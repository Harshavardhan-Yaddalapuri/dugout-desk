import type { Game, Person, Team } from "../domain/types.js";
import type { MlbClient } from "../mlb/client.js";
import { boxscoreUrl, liveFeedUrl, scheduleByDateUrl } from "../mlb/endpoints.js";
import { assertSeasonDate } from "../mlb/record.js";
import { assertCalendarDate, SeasonWindowError } from "../mlb/window.js";
import type {
  AppearanceWrite,
  IngestBatch,
  PitchWrite,
  PlateAppearanceWrite,
  StatsWriter,
} from "../repository/writer.js";
import {
  IngestShapeError,
  type ParsedAppearance,
  type ParsedPlateAppearance,
  type ParsedTeam,
  parseBoxscore,
  parseLiveFeed,
  parsePlateAppearances,
  parseSchedule,
} from "./parse.js";

export function dayBefore(isoDate: string): string {
  return shiftDate(isoDate, -1);
}

export function dayAfter(isoDate: string): string {
  return shiftDate(isoDate, 1);
}

export function eachDate(from: string, to: string): string[] {
  assertCalendarDate(from);
  assertCalendarDate(to);
  if (from > to) {
    throw new SeasonWindowError(from);
  }
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    cursor = dayAfter(cursor);
  }
  return dates;
}

function shiftDate(isoDate: string, days: number): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export async function ingestDate(
  date: string,
  client: MlbClient,
  writer: StatsWriter,
  options?: { live?: boolean },
): Promise<{
  games: number;
  appearances: number;
  pitches: number;
  feedsMissing: number;
  boxscoresMissing: number;
}> {
  assertSeasonDate(date);
  const schedule = await client.get(scheduleByDateUrl(date));
  const parsedGames = parseSchedule(schedule.body);
  const teams = new Map<number, ParsedTeam>();
  const people = new Map<number, Person>();
  const games: Game[] = [];
  const appearances: AppearanceWrite[] = [];
  const pitches: PitchWrite[] = [];
  const plateAppearances: PlateAppearanceWrite[] = [];
  const gamesWithKnownPitches: number[] = [];
  let feedsMissing = 0;
  let boxscoresMissing = 0;

  for (const parsed of parsedGames) {
    const cachedBox = await client.peek(boxscoreUrl(parsed.gamePk));
    let box = cachedBox;
    if (!box && options?.live) {
      box = await client.get(boxscoreUrl(parsed.gamePk));
    }
    if (!box || box.status < 200 || box.status >= 300) {
      boxscoresMissing += 1;
      continue;
    }
    const boxscore = parseBoxscore(box.body);
    mergeTeam(teams, parsed.away);
    mergeTeam(teams, parsed.home);
    for (const team of boxscore.teams) {
      mergeTeam(teams, team);
    }
    for (const row of boxscore.appearances) {
      rememberPerson(people, row);
      appearances.push({
        gamePk: parsed.gamePk,
        personId: row.personId,
        teamId: row.teamId,
        sequence: row.sequence,
        isStarter: row.isStarter,
        innings: row.innings,
        battersFaced: row.battersFaced,
        pitches: row.pitches,
        runs: row.runs,
        earnedRuns: row.earnedRuns,
      });
    }
    const feed = await client.peek(liveFeedUrl(parsed.gamePk));
    if (feed && feed.status >= 200 && feed.status < 300) {
      gamesWithKnownPitches.push(parsed.gamePk);
      for (const pitch of parseLiveFeed(feed.body)) {
        pitches.push({ gamePk: parsed.gamePk, ...pitch });
      }
      for (const plate of parsePlateAppearances(feed.body)) {
        rememberNamed(people, plate.batterId, plate.batterName);
        rememberNamed(people, plate.pitcherId, plate.pitcherName);
        plateAppearances.push(toPlateWrite(parsed.gamePk, plate));
      }
    } else {
      feedsMissing += 1;
    }
    const home = requireTeam(teams.get(parsed.home.id), parsed.gamePk);
    const away = requireTeam(teams.get(parsed.away.id), parsed.gamePk);
    rememberId(people, parsed.homeProbableId);
    rememberId(people, parsed.awayProbableId);
    games.push({
      gamePk: parsed.gamePk,
      officialDate: parsed.officialDate,
      season: parsed.season,
      gameType: parsed.gameType,
      homeTeamId: home.id,
      awayTeamId: away.id,
      startTimeUtc: parsed.startTimeUtc,
      venueId: parsed.venueId,
      venueName: parsed.venueName,
      homeProbableId: parsed.homeProbableId,
      awayProbableId: parsed.awayProbableId,
      status: parsed.status,
      doubleheaderFlag: parsed.doubleheaderFlag,
      resumedFromPk: parsed.resumedFromPk,
    });
  }

  const batch: IngestBatch = {
    teams: [...teams.values()].map((team) => requireTeam(team, team.id)),
    people: [...people.values()],
    games,
    appearances,
    pitches,
    plateAppearances,
    gamesWithKnownPitches,
  };
  await writer.writeBatch(batch);
  return {
    games: games.length,
    appearances: appearances.length,
    pitches: pitches.length,
    feedsMissing,
    boxscoresMissing,
  };
}

function mergeTeam(teams: Map<number, ParsedTeam>, parsed: ParsedTeam): void {
  const current = teams.get(parsed.id);
  teams.set(parsed.id, {
    id: parsed.id,
    name: parsed.name ?? current?.name ?? null,
    abbreviation: parsed.abbreviation ?? current?.abbreviation ?? null,
    league: parsed.league ?? current?.league ?? null,
    division: parsed.division ?? current?.division ?? null,
  });
}

function requireTeam(team: ParsedTeam | undefined, gamePk: number): Team {
  if (!team?.abbreviation || !team.league || !team.division) {
    throw new IngestShapeError(
      `team ${team?.id ?? "unknown"} on game ${gamePk} is missing abbreviation, league, or division`,
    );
  }
  return {
    id: team.id,
    abbreviation: team.abbreviation,
    league: team.league,
    division: team.division,
  };
}

function toPlateWrite(gamePk: number, plate: ParsedPlateAppearance): PlateAppearanceWrite {
  return {
    gamePk,
    atBatIndex: plate.atBatIndex,
    batterId: plate.batterId,
    pitcherId: plate.pitcherId,
    batSide: plate.batSide,
    pitchHand: plate.pitchHand,
    eventType: plate.eventType,
    onBase: plate.onBase,
    countsInObp: plate.countsInObp,
  };
}

function rememberNamed(people: Map<number, Person>, id: number, name: string | null): void {
  const current = people.get(id);
  const placeholder = `Person ${id}`;
  const fullName =
    current && current.fullName !== placeholder ? current.fullName : (name ?? placeholder);
  people.set(id, {
    id,
    fullName,
    bats: current?.bats ?? null,
    throws: current?.throws ?? null,
    primaryPosition: current?.primaryPosition ?? null,
    debut: current?.debut ?? null,
  });
}

function rememberId(people: Map<number, Person>, id: number | null): void {
  if (id === null || people.has(id)) {
    return;
  }
  people.set(id, {
    id,
    fullName: `Person ${id}`,
    bats: null,
    throws: null,
    primaryPosition: null,
    debut: null,
  });
}

function rememberPerson(people: Map<number, Person>, row: ParsedAppearance): void {
  const current = people.get(row.personId);
  people.set(row.personId, {
    id: row.personId,
    fullName: row.fullName || current?.fullName || `Person ${row.personId}`,
    bats: current?.bats ?? null,
    throws: current?.throws ?? null,
    primaryPosition: row.primaryPosition ?? current?.primaryPosition ?? null,
    debut: current?.debut ?? null,
  });
}
