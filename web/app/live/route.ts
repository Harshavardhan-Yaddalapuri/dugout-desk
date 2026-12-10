import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import {
  gameStateAt,
  livePollEnabled,
  type RecordedFeed,
  WARMUP_STATUS,
} from "@dugout-desk/api/live";
import { boardRows, defaultRules, resolveAsOf } from "@dugout-desk/api/rules";
import { loadBoardPitchers, loadConstraints, loadHeaderGames } from "../../lib/desk";

export const dynamic = "force-dynamic";

const DESK_DATE = "2024-06-18";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const gamePk = Number(url.searchParams.get("gamePk"));
  const replay = url.searchParams.get("replay") === "1";
  const step = Number(url.searchParams.get("step") ?? "0");
  if (!Number.isInteger(gamePk)) {
    return html("gamePk must be an integer", 400);
  }
  if (replay) {
    const file = replayFile(gamePk);
    let feed: RecordedFeed;
    try {
      feed = JSON.parse(readFileSync(file, "utf8")) as RecordedFeed;
    } catch {
      return html("replay is not recorded", 404);
    }
    const state = gameStateAt(feed, Number.isInteger(step) ? step : 0);
    const runners = (["first", "second", "third"] as const)
      .filter((base) => state.runners[base] !== null)
      .join(", ");
    const body = `<h1>Replay step ${step}</h1><p>Inning ${state.inning} ${state.half}, ${state.outs} outs, ${state.awayScore}-${state.homeScore}.</p><p>Runners: ${runners || "none"}.</p><p>Batter ${state.batter.name}. On deck ${state.onDeck.name}.</p><p>${WARMUP_STATUS}</p>`;
    return html(body, 200);
  }
  if (livePollEnabled()) {
    return html("live polling is on and this server has no cached feed yet", 200);
  }
  const [loaded, games, constraints] = await Promise.all([
    loadBoardPitchers(DESK_DATE),
    loadHeaderGames(DESK_DATE),
    loadConstraints(DESK_DATE),
  ]);
  const asOf = resolveAsOf(DESK_DATE, CLUB_TEAM_ID, games);
  const rows = boardRows(loaded.pitchers, asOf, defaultRules, { constraints });
  const list = rows.map((row) => `<li>${row.name} ${row.state}</li>`).join("");
  return html(`<h1>Not live</h1><p>not live</p><ul>${list}</ul>`, 200);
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
    `<!doctype html><html><head><meta charset="utf-8"><title>Live</title></head><body><main>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
