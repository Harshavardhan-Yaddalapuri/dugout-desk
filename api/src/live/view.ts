import { defaultRules } from "../rules/defaults.js";
import { readLiveFeed } from "./poll.js";
import { cannotReturnTomorrow, type LiveArm, rankLive } from "./rank.js";
import { feedState, type GameState, WARMUP_STATUS } from "./state.js";

export type LiveBullpenArm = LiveArm & { outings: number[] };

export type LivePanels = {
  ranked: (LiveArm & { tomorrow: boolean })[];
  burned: { personId: number; name: string }[];
};

export function livePanels(
  arms: readonly LiveBullpenArm[],
  burnedIds: readonly number[],
  date: string,
): LivePanels {
  const ranked = rankLive(arms, burnedIds).map((arm) => {
    const source = arms.find((item) => item.personId === arm.personId);
    const tomorrow = cannotReturnTomorrow(
      {
        pitchers: [
          {
            personId: arm.personId,
            name: arm.name,
            onActiveRoster: true,
            seasonAppearances: 0,
            appearances: [],
          },
        ],
        rules: defaultRules,
      },
      arm.personId,
      date,
      source?.outings ?? [],
    );
    return { ...arm, tomorrow };
  });
  const burned = arms
    .filter((arm) => burnedIds.includes(arm.personId))
    .map((arm) => ({ personId: arm.personId, name: arm.name }));
  return { ranked, burned };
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
