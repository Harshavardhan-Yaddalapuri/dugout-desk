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
  batterHand: "L" | "R" | null;
};

export type RecordedFeed = {
  gamePk: number;
  plays: {
    about: { inning: number; halfInning: GameHalf; outs: number };
    result: { awayScore: number; homeScore: number };
    runners: { first: number | null; second: number | null; third: number | null };
    matchup: {
      batter: { id: number; fullName: string; batSide?: "L" | "R" };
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

export function gameStateAt(feed: { plays: RecordedFeed["plays"] }, step: number): GameState {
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
    batterHand: handCode(play.matchup.batter.batSide),
  };
}

function handCode(value: unknown): "L" | "R" | null {
  return value === "L" || value === "R" ? value : null;
}

export function feedState(body: unknown): GameState | null {
  if (isRecord(body) && Array.isArray(body.plays) && body.plays.length > 0) {
    try {
      return gameStateAt(body as RecordedFeed, body.plays.length - 1);
    } catch {
      return null;
    }
  }
  if (!isRecord(body) || !isRecord(body.liveData)) {
    return null;
  }
  const live = body.liveData;
  if (!isRecord(live.linescore)) {
    return null;
  }
  return linescoreState(live.linescore, live.plays);
}

export const WARMUP_STATUS = "warm-up status: not in the public feed";

function linescoreState(linescore: Record<string, unknown>, plays: unknown): GameState | null {
  const half = halfOf(linescore.inningHalf);
  const inning = linescore.currentInning;
  const teams = isRecord(linescore.teams) ? linescore.teams : null;
  const away = teams && isRecord(teams.away) ? teams.away.runs : null;
  const home = teams && isRecord(teams.home) ? teams.home.runs : null;
  const offense = isRecord(linescore.offense) ? linescore.offense : null;
  const batter = personOf(offense?.batter);
  const onDeck = personOf(offense?.onDeck);
  if (
    half === null ||
    typeof inning !== "number" ||
    typeof linescore.outs !== "number" ||
    typeof away !== "number" ||
    typeof home !== "number" ||
    !batter ||
    !onDeck
  ) {
    return null;
  }
  return {
    inning,
    half,
    outs: linescore.outs,
    awayScore: away,
    homeScore: home,
    runners: {
      first: runnerId(offense?.first),
      second: runnerId(offense?.second),
      third: runnerId(offense?.third),
    },
    batter,
    onDeck,
    batterHand: handOf(linescore, plays),
  };
}

function handOf(linescore: Record<string, unknown>, plays: unknown): "L" | "R" | null {
  const fromPlay = currentBatSide(plays);
  if (fromPlay) {
    return fromPlay;
  }
  const offense = isRecord(linescore.offense) ? linescore.offense : null;
  const batter = offense && isRecord(offense.batter) ? offense.batter : null;
  const side = batter && isRecord(batter.batSide) ? batter.batSide.code : null;
  return side === "L" || side === "R" ? side : null;
}

function currentBatSide(plays: unknown): "L" | "R" | null {
  if (!isRecord(plays) || !isRecord(plays.currentPlay)) {
    return null;
  }
  const matchup = plays.currentPlay.matchup;
  if (!isRecord(matchup) || !isRecord(matchup.batSide)) {
    return null;
  }
  const code = matchup.batSide.code;
  return code === "L" || code === "R" ? code : null;
}

function halfOf(value: unknown): GameHalf | null {
  if (typeof value !== "string") {
    return null;
  }
  const text = value.toLowerCase();
  if (text.startsWith("top")) {
    return "top";
  }
  if (text.startsWith("bot")) {
    return "bottom";
  }
  return null;
}

function personOf(value: unknown): { id: number; name: string } | null {
  if (!isRecord(value) || typeof value.id !== "number" || typeof value.fullName !== "string") {
    return null;
  }
  return { id: value.id, name: value.fullName };
}

function runnerId(value: unknown): number | null {
  if (!isRecord(value) || typeof value.id !== "number") {
    return null;
  }
  return value.id;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
