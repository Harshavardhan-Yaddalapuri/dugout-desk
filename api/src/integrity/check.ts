import type pg from "pg";
import { SEASON_MAX, SEASON_MIN } from "../config.js";
import type { Dataset, Game, RosterStint } from "../domain/types.js";

export type IntegrityFailure = {
  check: string;
  key: string;
  detail: string;
};

export function checkDataset(data: Dataset): IntegrityFailure[] {
  const failures: IntegrityFailure[] = [];
  const teamIds = new Set(data.teams.map((team) => team.id));
  const gameIds = new Set(data.games.map((game) => game.gamePk));
  const seenGame = new Set<number>();
  const duplicateGame = new Set<number>();
  for (const game of data.games) {
    if (seenGame.has(game.gamePk)) {
      duplicateGame.add(game.gamePk);
    }
    seenGame.add(game.gamePk);
    if (!hasTwoTeams(game, teamIds)) {
      failures.push({
        check: "game-teams",
        key: `game:${game.gamePk}`,
        detail: "game does not have two teams",
      });
    }
    if (game.season < SEASON_MIN || game.season > SEASON_MAX) {
      failures.push({
        check: "season-window",
        key: `game:${game.gamePk}`,
        detail: `season ${game.season} is outside ${SEASON_MIN}-${SEASON_MAX}`,
      });
    }
  }
  for (const gamePk of duplicateGame) {
    failures.push({
      check: "duplicate-game-pk",
      key: `game:${gamePk}`,
      detail: "duplicate gamePk",
    });
  }
  for (const gamePk of doubleheaderShared(data.games)) {
    failures.push({
      check: "doubleheader-game-pk",
      key: `game:${gamePk}`,
      detail: "doubleheader legs share a gamePk",
    });
  }
  for (const row of data.appearances) {
    if (!gameIds.has(row.gamePk)) {
      failures.push({
        check: "appearance-game",
        key: `appearance:${row.gamePk}:${row.personId}`,
        detail: "appearance has no game",
      });
    }
    failures.push(...negativeAppearance(row));
  }
  for (const row of overlappingStints(data.rosterStints)) {
    failures.push(row);
  }
  return failures;
}

export async function checkDatabase(pool: pg.Pool): Promise<IntegrityFailure[]> {
  const failures: IntegrityFailure[] = [];
  const seasons = await pool.query<{ game_pk: string; season: number }>(
    `SELECT game_pk, season FROM games WHERE season < $1 OR season > $2`,
    [SEASON_MIN, SEASON_MAX],
  );
  for (const row of seasons.rows) {
    failures.push({
      check: "season-window",
      key: `game:${row.game_pk}`,
      detail: `season ${row.season} is outside ${SEASON_MIN}-${SEASON_MAX}`,
    });
  }
  const duplicates = await pool.query<{ game_pk: string }>(
    `SELECT game_pk FROM games GROUP BY game_pk HAVING count(*) > 1`,
  );
  for (const row of duplicates.rows) {
    failures.push({
      check: "duplicate-game-pk",
      key: `game:${row.game_pk}`,
      detail: "duplicate gamePk",
    });
  }
  const oneTeam = await pool.query<{ game_pk: string }>(
    `SELECT g.game_pk
     FROM games g
     LEFT JOIN teams home ON home.id = g.home_team_id
     LEFT JOIN teams away ON away.id = g.away_team_id
     WHERE g.home_team_id = g.away_team_id
        OR home.id IS NULL
        OR away.id IS NULL`,
  );
  for (const row of oneTeam.rows) {
    failures.push({
      check: "game-teams",
      key: `game:${row.game_pk}`,
      detail: "game does not have two teams",
    });
  }
  const orphanAppearances = await pool.query<{ game_pk: string; person_id: number }>(
    `SELECT a.game_pk, a.person_id
     FROM appearances a
     WHERE NOT EXISTS (SELECT 1 FROM games g WHERE g.game_pk = a.game_pk)`,
  );
  for (const row of orphanAppearances.rows) {
    failures.push({
      check: "appearance-game",
      key: `appearance:${row.game_pk}:${row.person_id}`,
      detail: "appearance has no game",
    });
  }
  const orphanPitches = await pool.query<{ appearance_id: string; pitch_number: number }>(
    `SELECT p.appearance_id, p.pitch_number
     FROM pitches p
     WHERE NOT EXISTS (SELECT 1 FROM appearances a WHERE a.id = p.appearance_id)`,
  );
  for (const row of orphanPitches.rows) {
    failures.push({
      check: "pitch-appearance",
      key: `pitch:${row.appearance_id}:${row.pitch_number}`,
      detail: "pitch has no appearance",
    });
  }
  const negative = await pool.query<{
    game_pk: string;
    person_id: number;
    pitches: number | null;
    batters_faced: number | null;
    runs: number | null;
    earned_runs: number | null;
  }>(
    `SELECT game_pk, person_id, pitches, batters_faced, runs, earned_runs
     FROM appearances
     WHERE pitches < 0 OR batters_faced < 0 OR runs < 0 OR earned_runs < 0`,
  );
  for (const row of negative.rows) {
    failures.push(
      ...negativeAppearance({
        gamePk: Number(row.game_pk),
        personId: row.person_id,
        pitches: row.pitches,
        battersFaced: row.batters_faced,
        runs: row.runs,
        earnedRuns: row.earned_runs,
      }),
    );
  }
  const overlaps = await pool.query<{ person_id: number; roster_type: string }>(
    `SELECT DISTINCT a.person_id, a.roster_type
     FROM roster_stints a
     JOIN roster_stints b
       ON a.id < b.id
      AND a.person_id = b.person_id
      AND a.roster_type = b.roster_type
      AND daterange(a.from_date, COALESCE(a.to_date, 'infinity'::date), '[]')
          && daterange(b.from_date, COALESCE(b.to_date, 'infinity'::date), '[]')`,
  );
  for (const row of overlaps.rows) {
    failures.push({
      check: "roster-overlap",
      key: `person:${row.person_id}:${row.roster_type}`,
      detail: "roster stints overlap",
    });
  }
  return failures;
}

export function renderFailures(failures: readonly IntegrityFailure[]): string {
  const lines = ["| check | key | detail |", "| --- | --- | --- |"];
  for (const failure of failures) {
    lines.push(`| ${failure.check} | ${failure.key} | ${failure.detail} |`);
  }
  return `${lines.join("\n")}\n`;
}

function negativeAppearance(row: {
  gamePk: number;
  personId: number;
  pitches: number | null;
  battersFaced: number | null;
  runs: number | null;
  earnedRuns: number | null;
}): IntegrityFailure[] {
  const key = `appearance:${row.gamePk}:${row.personId}`;
  const failures: IntegrityFailure[] = [];
  if (row.pitches !== null && row.pitches < 0) {
    failures.push({ check: "negative-pitches", key, detail: "negative pitch count" });
  }
  if (row.battersFaced !== null && row.battersFaced < 0) {
    failures.push({ check: "negative-batters-faced", key, detail: "negative batters faced" });
  }
  if (row.runs !== null && row.runs < 0) {
    failures.push({ check: "negative-runs", key, detail: "negative runs" });
  }
  if (row.earnedRuns !== null && row.earnedRuns < 0) {
    failures.push({ check: "negative-earned-runs", key, detail: "negative earned runs" });
  }
  return failures;
}

function hasTwoTeams(game: Game, teamIds: ReadonlySet<number>): boolean {
  return (
    game.homeTeamId !== game.awayTeamId &&
    teamIds.has(game.homeTeamId) &&
    teamIds.has(game.awayTeamId)
  );
}

function doubleheaderShared(games: readonly Game[]): number[] {
  const groups = new Map<string, Game[]>();
  for (const game of games) {
    if (game.doubleheaderFlag !== "S" && game.doubleheaderFlag !== "Y") {
      continue;
    }
    const teams = [game.homeTeamId, game.awayTeamId].sort((left, right) => left - right).join("-");
    const key = `${game.officialDate}|${teams}|${game.doubleheaderFlag}`;
    const group = groups.get(key) ?? [];
    group.push(game);
    groups.set(key, group);
  }
  const shared: number[] = [];
  for (const group of groups.values()) {
    const ids = new Set<number>();
    for (const game of group) {
      if (ids.has(game.gamePk)) {
        shared.push(game.gamePk);
      }
      ids.add(game.gamePk);
    }
  }
  return shared;
}

function overlappingStints(stints: readonly RosterStint[]): IntegrityFailure[] {
  const failures: IntegrityFailure[] = [];
  const reported = new Set<string>();
  for (let left = 0; left < stints.length; left += 1) {
    for (let right = left + 1; right < stints.length; right += 1) {
      const a = stints[left];
      const b = stints[right];
      if (!a || !b) {
        continue;
      }
      if (a.personId !== b.personId || a.rosterType !== b.rosterType) {
        continue;
      }
      if (!rangesOverlap(a.fromDate, a.toDate, b.fromDate, b.toDate)) {
        continue;
      }
      const key = `person:${a.personId}:${a.rosterType}`;
      if (reported.has(key)) {
        continue;
      }
      reported.add(key);
      failures.push({
        check: "roster-overlap",
        key,
        detail: "roster stints overlap",
      });
    }
  }
  return failures;
}

function rangesOverlap(
  leftFrom: string,
  leftTo: string | null,
  rightFrom: string,
  rightTo: string | null,
): boolean {
  const leftEnd = leftTo ?? "9999-12-31";
  const rightEnd = rightTo ?? "9999-12-31";
  return leftFrom <= rightEnd && rightFrom <= leftEnd;
}
