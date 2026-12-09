import type { AsOf } from "./availability.js";

export type HeaderGame = {
  gamePk: number;
  status: string;
  doubleheaderFlag: string;
  startTimeUtc: string | null;
  venueName: string | null;
  homeTeamId: number;
  awayTeamId: number;
  homeAbbrev: string;
  awayAbbrev: string;
  homeProbable: string | null;
  awayProbable: string | null;
};

export type HeaderView =
  | { kind: "no-game"; date?: string }
  | { kind: "doubleheader"; games: [HeaderGame, HeaderGame] }
  | { kind: "tbd"; game: HeaderGame; opponent: string; firstPitch: string | null }
  | { kind: "postponed"; games: HeaderGame[] }
  | { kind: "scheduled"; game: HeaderGame; opponent: string; firstPitch: string | null };

export function gameDayHeader(clubId: number, games: readonly HeaderGame[]): HeaderView {
  const mine = games
    .filter((game) => game.homeTeamId === clubId || game.awayTeamId === clubId)
    .sort(byFirstPitch);
  if (mine.length === 0) {
    return { kind: "no-game" };
  }
  if (mine.every(isScrubbed)) {
    return { kind: "postponed", games: mine };
  }
  const twin = mine.filter(
    (game) => game.doubleheaderFlag === "Y" || game.doubleheaderFlag === "S",
  );
  if (twin.length >= 2) {
    const first = twin[0];
    const second = twin[1];
    if (!first || !second) {
      return { kind: "no-game" };
    }
    return { kind: "doubleheader", games: [first, second] };
  }
  const game = mine[0];
  if (!game) {
    return { kind: "no-game" };
  }
  const opponent = game.homeTeamId === clubId ? game.awayAbbrev : game.homeAbbrev;
  if (isScrubbed(game)) {
    return { kind: "postponed", games: [game] };
  }
  const probable = game.homeTeamId === clubId ? game.homeProbable : game.awayProbable;
  const firstPitch = firstPitchLabel(game.startTimeUtc);
  if (probable === null || probable.trim() === "") {
    return { kind: "tbd", game, opponent, firstPitch };
  }
  return { kind: "scheduled", game, opponent, firstPitch };
}

function byFirstPitch(left: HeaderGame, right: HeaderGame): number {
  const leftStart = left.startTimeUtc ?? "";
  const rightStart = right.startTimeUtc ?? "";
  if (leftStart !== rightStart) {
    return leftStart < rightStart ? -1 : 1;
  }
  return left.gamePk - right.gamePk;
}

function isScrubbed(game: HeaderGame): boolean {
  const status = game.status.toLowerCase();
  return status.includes("postpon") || status.includes("cancel");
}

export function resolveAsOf(date: string, clubId: number, games: readonly HeaderGame[]): AsOf {
  const mine = games
    .filter((game) => game.homeTeamId === clubId || game.awayTeamId === clubId)
    .sort(byFirstPitch);
  const upcoming = mine.find((game) => !game.status.toLowerCase().includes("final"));
  const game = upcoming ?? mine[mine.length - 1];
  if (!game) {
    return { date };
  }
  return { date, gamePk: game.gamePk, startTimeUtc: game.startTimeUtc };
}

export function firstPitchLabel(startTimeUtc: string | null): string | null {
  if (!startTimeUtc) {
    return null;
  }
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date(startTimeUtc))
    .replaceAll("\u202f", " ")
    .replaceAll("\u00a0", " ");
  return `${formatted} ET`;
}
