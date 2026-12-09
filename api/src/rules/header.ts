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
  | { kind: "no-game" }
  | { kind: "doubleheader"; games: [HeaderGame, HeaderGame] }
  | { kind: "tbd"; game: HeaderGame; opponent: string; firstPitch: string | null }
  | { kind: "postponed"; game: HeaderGame; opponent: string }
  | { kind: "scheduled"; game: HeaderGame; opponent: string; firstPitch: string | null };

export function gameDayHeader(clubId: number, games: readonly HeaderGame[]): HeaderView {
  const mine = games
    .filter((game) => game.homeTeamId === clubId || game.awayTeamId === clubId)
    .sort((left, right) => left.gamePk - right.gamePk);
  if (mine.length === 0) {
    return { kind: "no-game" };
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
  if (game.status.toLowerCase().includes("postpon")) {
    return { kind: "postponed", game, opponent };
  }
  const probable = game.homeTeamId === clubId ? game.homeProbable : game.awayProbable;
  const firstPitch = firstPitchLabel(game.startTimeUtc);
  if (probable === null || probable.trim() === "") {
    return { kind: "tbd", game, opponent, firstPitch };
  }
  return { kind: "scheduled", game, opponent, firstPitch };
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
