import type { DatedSplitInput } from "../domain/plate.js";
import { estimateVsHand } from "../matchup/grid.js";
import type { PitcherConstraint } from "../rules/constraint.js";
import { defaultRules } from "../rules/defaults.js";
import { readLiveFeed } from "./poll.js";
import { cannotReturnTomorrow, type LiveArm, rankLive, realOutingPitches } from "./rank.js";
import {
  feedState,
  type GameState,
  gameStateAt,
  type RecordedFeed,
  WARMUP_STATUS,
} from "./state.js";

export type LiveAppearance = {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced: number | null;
  isStarter: boolean;
  confidencePadding?: boolean;
};

export type LiveBullpenArm = LiveArm & {
  outings?: number[];
  appearances?: readonly LiveAppearance[];
};

export type LivePanels = {
  ranked: (LiveArm & { tomorrow: boolean })[];
  burned: { personId: number; name: string }[];
};

export function livePanels(
  arms: readonly LiveBullpenArm[],
  burnedIds: readonly number[],
  date: string,
  constraints: readonly PitcherConstraint[] = [],
): LivePanels {
  const ranked = rankLive(arms, burnedIds).map((arm) => {
    const source = arms.find((item) => item.personId === arm.personId);
    const stored = source?.appearances?.filter((row) => row.date < date);
    const counts = source?.appearances
      ? realOutingPitches(stored ?? [], date)
      : (source?.outings ?? []);
    const appearances = (stored ?? [])
      .filter((row) => row.confidencePadding !== true)
      .map((row) => ({
        id: row.id,
        gamePk: row.gamePk,
        date: row.date,
        pitches: row.pitches,
        battersFaced: row.battersFaced,
        isStarter: row.isStarter,
      }));
    const tomorrow = cannotReturnTomorrow(
      {
        pitchers: [
          {
            personId: arm.personId,
            name: arm.name,
            onActiveRoster: true,
            seasonAppearances: appearances.length,
            appearances,
          },
        ],
        rules: defaultRules,
        constraints,
      },
      arm.personId,
      date,
      counts,
    );
    return { ...arm, tomorrow };
  });
  const burned = arms
    .filter((arm) => burnedIds.includes(arm.personId))
    .map((arm) => ({ personId: arm.personId, name: arm.name }));
  return { ranked, burned };
}

export type ReplaySplit = {
  pitcherId: number;
  batSide: "L" | "R";
  onBase: number;
  out: number;
};

export function expandSplits(splits: readonly ReplaySplit[]): DatedSplitInput[] {
  const plates: DatedSplitInput[] = [];
  for (const split of splits) {
    const total = split.onBase + split.out;
    for (let index = 0; index < total; index += 1) {
      plates.push({
        batterId: 0,
        pitcherId: split.pitcherId,
        batSide: split.batSide,
        pitchHand: "R",
        season: 2024,
        officialDate: "2024-06-01",
        onBase: index < split.onBase,
        countsInObp: true,
      });
    }
  }
  return plates;
}

export function panelsForHand(
  arms: readonly LiveBullpenArm[],
  burned: readonly number[],
  date: string,
  batterHand: "L" | "R" | null,
  plates: readonly DatedSplitInput[],
  constraints: readonly PitcherConstraint[] = [],
): LivePanels {
  const estimated = arms.map((arm) => {
    const split =
      batterHand === null ? null : estimateVsHand(plates, arm.personId, batterHand, date);
    return {
      ...arm,
      estimate: split?.estimate ?? null,
      pa: split?.pa ?? 0,
      confidence: split?.confidence ?? "low",
    };
  });
  return livePanels(estimated, burned, date, constraints);
}

export function replayFromFeed(
  feed: {
    bullpen?: readonly LiveBullpenArm[];
    burned?: readonly number[];
    date?: string;
    splits?: readonly ReplaySplit[];
    plays: RecordedFeed["plays"];
  },
  step: number,
): LivePanels {
  const state = gameStateAt(feed, step);
  return panelsForHand(
    feed.bullpen ?? [],
    feed.burned ?? [],
    feed.date ?? "2024-06-18",
    state.batterHand,
    expandSplits(feed.splits ?? []),
  );
}

export async function loadPolledState(
  client: { get(url: string): Promise<unknown> },
  gamePk: number,
  now: number,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ failed: boolean; state: GameState | null; body: unknown }> {
  try {
    const body = await readLiveFeed(client, gamePk, now, env);
    return { failed: false, state: body ? stateFromBody(body) : null, body };
  } catch {
    return { failed: true, state: null, body: null };
  }
}

export function stateFromBody(body: unknown): GameState | null {
  return feedState(decodeBody(body));
}

export function recordedBullpen(body: unknown): {
  arms: LiveBullpenArm[];
  burned: number[];
  date: string | null;
} | null {
  const json = decodeBody(body);
  if (!json || typeof json !== "object" || !("bullpen" in json)) {
    return null;
  }
  const record = json as { bullpen?: unknown; burned?: unknown; date?: unknown };
  if (!Array.isArray(record.bullpen)) {
    return null;
  }
  return {
    arms: record.bullpen as LiveBullpenArm[],
    burned: numberList(record.burned),
    date: typeof record.date === "string" ? record.date : null,
  };
}

export function burnedPitcherIds(body: unknown): number[] {
  const json = decodeBody(body);
  if (!json || typeof json !== "object") {
    return [];
  }
  const record = json as { burned?: unknown; liveData?: unknown };
  const listed = numberList(record.burned);
  if (listed.length > 0) {
    return listed;
  }
  const live = record.liveData;
  if (!live || typeof live !== "object" || !("boxscore" in live)) {
    return [];
  }
  const box = (live as { boxscore?: unknown }).boxscore;
  if (!box || typeof box !== "object" || !("teams" in box)) {
    return [];
  }
  const teams = (box as { teams?: unknown }).teams;
  if (!teams || typeof teams !== "object") {
    return [];
  }
  const ids: number[] = [];
  for (const side of Object.values(teams)) {
    if (side && typeof side === "object" && "pitchers" in side) {
      ids.push(...numberList((side as { pitchers?: unknown }).pitchers));
    }
  }
  return ids;
}

export function liveDocument(input: {
  heading: string;
  banner: string | null;
  state: GameState | null;
  panels: LivePanels | null;
  board: string;
}): string {
  const banner = input.banner ? `<p>${escapeHtml(input.banner)}</p>` : "";
  const state = input.state
    ? `<p>Inning ${input.state.inning} ${input.state.half}, ${input.state.outs} outs, ${input.state.awayScore}-${input.state.homeScore}.</p><p>Batter ${escapeHtml(input.state.batter.name)}. On deck ${escapeHtml(input.state.onDeck.name)}.</p><p>${WARMUP_STATUS}</p>`
    : "";
  const panels = input.panels ? renderPanels(input.panels) : "";
  return `<h1>${escapeHtml(input.heading)}</h1>${banner}${state}${panels}${input.board}`;
}

function renderPanels(panels: LivePanels): string {
  const ranked = panels.ranked
    .map((arm) => {
      const estimate =
        arm.estimate === null
          ? "no data"
          : `estimate ${arm.estimate.toFixed(3)} PA ${arm.pa} ${arm.confidence}`;
      const tomorrow = arm.tomorrow ? " Down tomorrow if used now" : "";
      return `<li data-person="${arm.personId}">${escapeHtml(arm.name)} ${estimate}${tomorrow}</li>`;
    })
    .join("");
  const burned = panels.burned
    .map((arm) => `<li data-person="${arm.personId}">${escapeHtml(arm.name)}</li>`)
    .join("");
  return `<h2>Ranked</h2><ol data-ranked>${ranked}</ol><h2>Burned</h2><ul data-burned>${burned}</ul>`;
}

function numberList(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is number => typeof item === "number");
}

function decodeBody(body: unknown): unknown {
  const bytes = bodyBytes(body);
  if (bytes) {
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }
  return body;
}

function bodyBytes(body: unknown): Uint8Array | null {
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body && typeof body === "object" && "body" in body) {
    const inner = (body as { body: unknown }).body;
    if (inner instanceof Uint8Array) {
      return inner;
    }
  }
  return null;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
