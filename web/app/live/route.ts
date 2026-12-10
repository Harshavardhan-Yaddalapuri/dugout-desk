import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLUB_TEAM_ID, USER_AGENT } from "@dugout-desk/api/config";
import {
  gameStateAt,
  type LiveBullpenArm,
  liveDocument,
  livePanels,
  livePollEnabled,
  loadPolledState,
  replayStep,
} from "@dugout-desk/api/live";
import { createFetchTransport, DiskCache, MlbClient } from "@dugout-desk/api/mlb";
import { defaultCacheDir } from "@dugout-desk/api/paths";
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
  const feed = decodeFeed(loaded.body);
  const panels = feed?.bullpen
    ? livePanels(feed.bullpen, feed.burned ?? [], feed.date ?? DESK_DATE)
    : (await deskPanels()).panels;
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

function liveClient(): { get(url: string): Promise<unknown> } {
  return new MlbClient({
    transport: createFetchTransport(),
    cache: new DiskCache(defaultCacheDir()),
    clock: {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    userAgent: USER_AGENT,
  });
}

async function deskPanels(): Promise<{ panels: ReturnType<typeof livePanels>; board: string }> {
  const [loaded, games, constraints] = await Promise.all([
    loadBoardPitchers(DESK_DATE),
    loadHeaderGames(DESK_DATE),
    loadConstraints(DESK_DATE),
  ]);
  const asOf = resolveAsOf(DESK_DATE, CLUB_TEAM_ID, games);
  const rows = boardRows(loaded.pitchers, asOf, defaultRules, { constraints });
  const arms: LiveBullpenArm[] = rows.map((row) => ({
    personId: row.personId,
    name: row.name,
    state: row.state,
    estimate: null,
    pa: 0,
    confidence: "low",
    outings: [],
  }));
  const board = `<ul>${rows.map((row) => `<li>${row.name} ${row.state}</li>`).join("")}</ul>`;
  return { panels: livePanels(arms, [], DESK_DATE), board };
}

async function notLiveDocument(banner: string): Promise<string> {
  const desk = await deskPanels();
  return liveDocument({
    heading: "Not live",
    banner,
    state: null,
    panels: desk.panels,
    board: desk.board,
  });
}

function decodeFeed(body: unknown): ReplayFile | null {
  if (body && typeof body === "object" && "body" in body) {
    const inner = (body as { body: unknown }).body;
    if (inner instanceof Uint8Array) {
      try {
        return JSON.parse(new TextDecoder().decode(inner)) as ReplayFile;
      } catch {
        return null;
      }
    }
  }
  if (body && typeof body === "object" && "plays" in body) {
    return body as ReplayFile;
  }
  return null;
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
