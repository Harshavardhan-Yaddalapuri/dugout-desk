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
    if (row.pitches !== null && row.pitches < 0) {
      failures.push({
        check: "negative-pitches",
        key: `appearance:${row.gamePk}:${row.personId}`,
        detail: "negative pitch count",
      });
    }
  }
  for (const row of overlappingStints(data.rosterStints)) {
    failures.push(row);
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
