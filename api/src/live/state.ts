export type GameHalf = "top" | "bottom";

export type GameState = {
  inning: number;
  half: GameHalf;
  outs: number;
  awayScore: number;
  homeScore: number;
  runners: { first: number | null; second: number | null; third: number | null };
  batter: { id: number; name: string };
  onDeck: { id: number; name: string };
};

export type RecordedFeed = {
  gamePk: number;
  plays: {
    about: { inning: number; halfInning: GameHalf; outs: number };
    result: { awayScore: number; homeScore: number };
    runners: { first: number | null; second: number | null; third: number | null };
    matchup: {
      batter: { id: number; fullName: string };
      onDeck: { id: number; fullName: string };
    };
  }[];
};

export function replayStep(
  raw: string | null,
  length: number,
): { ok: true; step: number } | { ok: false; message: string } {
  const text = raw === null || raw === "" ? "0" : raw;
  if (!/^(0|[1-9]\d*)$/.test(text)) {
    return { ok: false, message: "step must be a whole number from 0" };
  }
  const step = Number(text);
  if (step >= length) {
    return { ok: false, message: `step must be from 0 to ${length - 1}` };
  }
  return { ok: true, step };
}

export function gameStateAt(feed: RecordedFeed, step: number): GameState {
  const play = feed.plays[step];
  if (!play) {
    throw new Error(`step ${step} is outside ${feed.plays.length} half-innings`);
  }
  return {
    inning: play.about.inning,
    half: play.about.halfInning,
    outs: play.about.outs,
    awayScore: play.result.awayScore,
    homeScore: play.result.homeScore,
    runners: play.runners,
    batter: { id: play.matchup.batter.id, name: play.matchup.batter.fullName },
    onDeck: { id: play.matchup.onDeck.id, name: play.matchup.onDeck.fullName },
  };
}

export const WARMUP_STATUS = "warm-up status: not in the public feed";
