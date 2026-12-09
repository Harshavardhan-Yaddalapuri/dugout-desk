import type { Game, Person, Team } from "../domain/types.js";
import type { MlbClient } from "../mlb/client.js";
import { boxscoreUrl, liveFeedUrl, scheduleByDateUrl } from "../mlb/endpoints.js";
import { assertSeasonDate } from "../mlb/record.js";
import type {
  AppearanceWrite,
  IngestBatch,
  PitchWrite,
  StatsWriter,
} from "../repository/writer.js";
import {
  IngestShapeError,
  type ParsedAppearance,
  type ParsedTeam,
  parseBoxscore,
  parseLiveFeed,
  parseSchedule,
} from "./parse.js";

export async function ingestDate(
  date: string,
  client: MlbClient,
  writer: StatsWriter,
): Promise<{ games: number; appearances: number; pitches: number; feedsMissing: number }> {
  assertSeasonDate(date);
  const schedule = await client.get(scheduleByDateUrl(date));
  const parsedGames = parseSchedule(schedule.body);
  const teams = new Map<number, ParsedTeam>();
  const people = new Map<number, Person>();
  const games: Game[] = [];
  const appearances: AppearanceWrite[] = [];
  const pitches: PitchWrite[] = [];
  let feedsMissing = 0;

  for (const parsed of parsedGames) {
    const box = await client.get(boxscoreUrl(parsed.gamePk));
    const boxscore =
      box.status >= 200 && box.status < 300
        ? parseBoxscore(box.body)
        : { teams: [], appearances: [] };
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
      for (const pitch of parseLiveFeed(feed.body)) {
        pitches.push({ gamePk: parsed.gamePk, ...pitch });
      }
    } else {
      feedsMissing += 1;
    }
    const home = requireTeam(teams.get(parsed.home.id), parsed.gamePk);
    const away = requireTeam(teams.get(parsed.away.id), parsed.gamePk);
    games.push({
      gamePk: parsed.gamePk,
      officialDate: parsed.officialDate,
      season: parsed.season,
      gameType: parsed.gameType,
      homeTeamId: home.id,
      awayTeamId: away.id,
      startTimeUtc: parsed.startTimeUtc,
      venueId: parsed.venueId,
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
  };
  await writer.writeBatch(batch);
  return {
    games: games.length,
    appearances: appearances.length,
    pitches: pitches.length,
    feedsMissing,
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
