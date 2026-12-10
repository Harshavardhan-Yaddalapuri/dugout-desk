import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLUB_TEAM_ID, USER_AGENT } from "@dugout-desk/api/config";
import {
  burnedPitcherIds,
  type GameState,
  gameStateAt,
  type LiveBullpenArm,
  liveDocument,
  livePanels,
  livePollEnabled,
  loadPolledState,
  recordedBullpen,
  replayStep,
} from "@dugout-desk/api/live";
import { estimateVsHand } from "@dugout-desk/api/matchup";
import { createFetchTransport, DiskCache, MlbClient } from "@dugout-desk/api/mlb";
import { defaultCacheDir } from "@dugout-desk/api/paths";
import { createRepository } from "@dugout-desk/api/repository";
import { boardRows, defaultRules, resolveAsOf } from "@dugout-desk/api/rules";
import { loadBoardPitchers, loadConstraints, loadHeaderGames } from "../../lib/desk";

export const dynamic = "force-dynamic";

const DESK_DATE = "2024-06-18";

type ReplayFile = {
  gamePk: number;
  plays: {
    about: { inning: number; halfInning: "top" | "bottom"; outs: number };
    result: { awayScore: number; homeScore: number };
    runners: { first: number | null; second: number | null; third: number | null };
    matchup: {
      batter: { id: number; fullName: string };
      onDeck: { id: number; fullName: string };
    };
  }[];
  bullpen?: LiveBullpenArm[];
  burned?: number[];
  date?: string;
};

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const gamePk = Number(url.searchParams.get("gamePk"));
  if (!Number.isInteger(gamePk)) {
    return html("gamePk must be an integer", 400);
  }
  if (url.searchParams.get("replay") === "1") {
    return replayResponse(gamePk, url.searchParams.get("step"));
  }
  if (livePollEnabled()) {
    return polledResponse(gamePk);
  }
  return html(await notLiveDocument("not live"), 200);
}

async function replayResponse(gamePk: number, rawStep: string | null): Promise<Response> {
  const file = replayFile(gamePk);
  let feed: ReplayFile;
  try {
    feed = JSON.parse(readFileSync(file, "utf8")) as ReplayFile;
  } catch {
    return html("replay is not recorded", 404);
  }
  const parsed = replayStep(rawStep, feed.plays.length);
  if (!parsed.ok) {
    return html(parsed.message, 400);
  }
  const state = gameStateAt(feed, parsed.step);
  const panels = livePanels(feed.bullpen ?? [], feed.burned ?? [], feed.date ?? DESK_DATE);
  return html(
    liveDocument({
      heading: `Replay step ${parsed.step}`,
      banner: null,
      state,
      panels,
      board: "",
    }),
    200,
  );
}

async function polledResponse(gamePk: number): Promise<Response> {
  const loaded = await loadPolledState(liveClient(), gamePk, Date.now());
  if (loaded.failed || !loaded.state) {
    return html(await notLiveDocument(loaded.failed ? "live feed failed" : "not live"), 200);
  }
  const recorded = recordedBullpen(loaded.body);
  const panels = recorded
    ? livePanels(recorded.arms, recorded.burned, recorded.date ?? DESK_DATE)
    : await deskRanked(loaded.state, burnedPitcherIds(loaded.body));
  return html(
    liveDocument({
      heading: `Live ${gamePk}`,
      banner: null,
      state: loaded.state,
      panels,
      board: "",
    }),
    200,
  );
}

let sharedClient: MlbClient | null = null;

function liveClient(): MlbClient {
  sharedClient ??= new MlbClient({
    transport: createFetchTransport(),
    cache: new DiskCache(defaultCacheDir()),
    clock: {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    userAgent: USER_AGENT,
  });
  return sharedClient;
}

async function deskRanked(
  state: GameState,
  burned: readonly number[],
): Promise<ReturnType<typeof livePanels>> {
  const { rows, pitchers } = await deskRows();
  const plates = await createRepository().listPlateAppearances(DESK_DATE);
  const arms: LiveBullpenArm[] = rows.map((row) => {
    const pitcher = pitchers.find((item) => item.personId === row.personId);
    const split =
      state.batterHand === null
        ? null
        : estimateVsHand(plates, row.personId, state.batterHand, DESK_DATE);
    return {
      personId: row.personId,
      name: row.name,
      state: row.state,
      estimate: split?.estimate ?? null,
      pa: split?.pa ?? 0,
      confidence: split?.confidence ?? "low",
      outings: (pitcher?.appearances ?? []).flatMap((item) =>
        item.pitches === null ? [] : [item.pitches],
      ),
    };
  });
  return livePanels(arms, burned, DESK_DATE);
}

async function deskBoard(): Promise<string> {
  const { rows } = await deskRows();
  return `<ul>${rows.map((row) => `<li>${row.name} ${row.state}</li>`).join("")}</ul>`;
}

async function deskRows() {
  const [loaded, games, constraints] = await Promise.all([
    loadBoardPitchers(DESK_DATE),
    loadHeaderGames(DESK_DATE),
    loadConstraints(DESK_DATE),
  ]);
  const asOf = resolveAsOf(DESK_DATE, CLUB_TEAM_ID, games);
  return {
    pitchers: loaded.pitchers,
    rows: boardRows(loaded.pitchers, asOf, defaultRules, { constraints }),
  };
}

async function notLiveDocument(banner: string): Promise<string> {
  return liveDocument({
    heading: "Not live",
    banner,
    state: null,
    panels: null,
    board: await deskBoard(),
  });
}

function replayFile(gamePk: number): string {
  const name = `replay-${gamePk}.json`;
  const candidates = [
    path.join(process.cwd(), "fixtures", "live", name),
    path.join(process.cwd(), "..", "fixtures", "live", name),
  ];
  return candidates.find((file) => existsSync(file)) ?? candidates[0] ?? name;
}

function html(body: string, status: number): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="20"><title>Live</title></head><body><main>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
