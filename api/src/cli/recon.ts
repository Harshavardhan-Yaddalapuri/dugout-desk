import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FIXTURE_BYTE_CAP, SEASON_MAX, SEASON_MIN, USER_AGENT } from "../config.js";
import type { FixtureManifest, FixtureManifestEntry } from "../fixtures/dataset.js";
import {
  createFetchTransport,
  DiskCache,
  type LiveLog,
  MlbClient,
  MlbGiveUpError,
  systemClock,
} from "../mlb/client.js";
import {
  boxscoreUrl,
  COPYRIGHT_URL,
  liveFeedUrl,
  personUrl,
  readScheduleGames,
  rosterUrl,
  type ScheduleGameRef,
  scheduleByDateUrl,
  scheduleSeasonUrl,
} from "../mlb/endpoints.js";
import { defaultCacheDir, defaultFixturesDir } from "../paths.js";

const cacheDir = defaultCacheDir();
const fixturesDir = defaultFixturesDir();
const evidenceDir = path.join(fixturesDir, "evidence");
const logPath = path.join(fixturesDir, "recon-log.txt");
const live: LiveLog[] = [];

function assertUrlWindow(url: string): void {
  const season = url.match(/[?&]season=(\d{4})/);
  const date = url.match(/[?&]date=(\d{4})-\d{2}-\d{2}/);
  for (const yearText of [season?.[1], date?.[1]]) {
    if (!yearText) {
      continue;
    }
    const year = Number(yearText);
    if (year < SEASON_MIN || year > SEASON_MAX) {
      throw new Error(`refusing ${url}`);
    }
  }
}

async function main(): Promise<void> {
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(evidenceDir, { recursive: true });
  writeFileSync(
    logPath,
    "# dugout-desk recon. Live requests only. Response bodies stay in .cache/mlb.\n",
  );
  const client = new MlbClient({
    transport: createFetchTransport(),
    cache: new DiskCache(cacheDir),
    clock: systemClock,
    userAgent: USER_AGENT,
    onLive(entry) {
      live.push(entry);
      const line = `${entry.startedAt} start ${entry.at} done ${entry.status} ${entry.bytes} ${entry.url}`;
      console.log(line);
      appendFileSync(logPath, `${line}\n`);
    },
  });

  const copyright = await fetchUrl(client, COPYRIGHT_URL);
  const season2025 = await fetchUrl(client, scheduleSeasonUrl(2025));
  const seasonGames = readScheduleGames(season2025.body);
  const split = findDoubleheader(seasonGames, "S");
  const straight = findDoubleheader(seasonGames, "Y");
  const doubleheader = split ?? straight;

  const early = await fetchUrl(client, scheduleByDateUrl("2023-06-15"));
  const earlyGames = readScheduleGames(early.body);
  const focus = doubleheader?.[0] ?? earlyGames[0];
  if (!focus) {
    throw new Error("no game in the 2023-2025 window to inspect");
  }

  const box = await fetchUrl(client, boxscoreUrl(focus.gamePk));
  const feed = await fetchUrl(client, liveFeedUrl(focus.gamePk));
  const active = await fetchUrl(client, rosterUrl(focus.homeTeamId, focus.officialDate, "active"));
  const forty = await fetchUrl(client, rosterUrl(focus.homeTeamId, focus.officialDate, "40Man"));
  const pitcher = readPitcher(box.body, focus.gamePk);
  const rosterRows = [...readRoster(active.body), ...readRoster(forty.body)];
  const activeRow = rosterRows.find((row) => row.statusCode === "A") ?? rosterRows[0];
  const optioned = rosterRows.find((row) => row.statusCode !== "A");
  const peopleIds = [pitcher.personId, activeRow?.personId, optioned?.personId].filter(
    (id): id is number => typeof id === "number",
  );
  const people = new Map<number, PersonBits>();
  for (const id of [...new Set(peopleIds)]) {
    const response = await fetchUrl(client, personUrl(id));
    const bits = readPerson(response.body);
    if (bits) {
      people.set(id, bits);
    }
  }

  const entries: FixtureManifestEntry[] = [];
  entries.push(
    writeEvidence(
      "copyright.txt",
      `${new TextDecoder().decode(copyright.body).trim()}\n`,
      COPYRIGHT_URL,
      copyright.fetchedAt,
      "usage notice body",
    ),
  );
  entries.push(
    writeEvidence(
      "doubleheader.json",
      json({
        season: 2025,
        flagCounts: flagCounts(seasonGames),
        split: split
          ? { officialDate: split[0]?.officialDate, games: split.slice(0, 2).map(trimGame) }
          : null,
        straight: straight
          ? { officialDate: straight[0]?.officialDate, games: straight.slice(0, 2).map(trimGame) }
          : null,
      }),
      scheduleSeasonUrl(2025),
      seasonFetchedAt(2025),
      "flag counts plus one split pair and one straight pair",
    ),
  );
  entries.push(
    writeEvidence(
      "boxscore-pitcher.json",
      json(pitcher),
      boxscoreUrl(focus.gamePk),
      fetchedAt(boxscoreUrl(focus.gamePk)),
      "one pitcher line, pitch count and batters faced",
    ),
  );
  entries.push(
    writeEvidence(
      "pitch.json",
      json(readPitch(feed.body, focus.gamePk)),
      liveFeedUrl(focus.gamePk),
      fetchedAt(liveFeedUrl(focus.gamePk)),
      "one pitch-level play event",
    ),
  );
  entries.push(
    writeEvidence(
      "roster.json",
      json({
        date: focus.officialDate,
        teamId: focus.homeTeamId,
        statusCodes: [...new Set(rosterRows.map((row) => row.statusCode))],
        active: activeRow ? withPerson(activeRow, people) : null,
        optioned: optioned ? withPerson(optioned, people) : null,
      }),
      rosterUrl(focus.homeTeamId, focus.officialDate, "40Man"),
      fetchedAt(rosterUrl(focus.homeTeamId, focus.officialDate, "40Man")),
      "one active roster row and one non-active row when present",
    ),
  );
  entries.push(
    writeEvidence(
      "schedule-2023-06-15.json",
      json({
        date: "2023-06-15",
        gameCount: earlyGames.length,
        game: earlyGames[0] ? trimGame(earlyGames[0]) : null,
      }),
      scheduleByDateUrl("2023-06-15"),
      fetchedAt(scheduleByDateUrl("2023-06-15")),
      "one game from the first season in the window",
    ),
  );

  mergeManifest(entries);
  writeLog();
  const gaps = liveGaps();
  console.log(
    JSON.stringify(
      {
        liveRequests: live.length,
        minGapMs: gaps.min,
        doubleheader: {
          split: split?.[0]?.officialDate ?? null,
          straight: straight?.[0]?.officialDate ?? null,
        },
        focusGamePk: focus.gamePk,
        rawLiveBytes: live.find((entry) => entry.url.includes("/feed/live"))?.bytes ?? null,
        evidence: entries.map((entry) => entry.path),
      },
      null,
      2,
    ),
  );
}

async function fetchUrl(client: MlbClient, url: string) {
  assertUrlWindow(url);
  const result = await client.get(url);
  return { ...result, fetchedAt: fetchedAt(url) };
}

function seasonFetchedAt(season: number): string {
  return fetchedAt(scheduleSeasonUrl(season));
}

function fetchedAt(url: string): string {
  return live.find((entry) => entry.url === url)?.at ?? new Date().toISOString();
}

function findDoubleheader(games: ScheduleGameRef[], flag: "Y" | "S"): ScheduleGameRef[] | null {
  const groups = new Map<string, ScheduleGameRef[]>();
  for (const game of games) {
    if (game.doubleHeader !== flag) {
      continue;
    }
    const key = `${game.officialDate}:${game.homeTeamId}:${game.awayTeamId}`;
    const list = groups.get(key) ?? [];
    list.push(game);
    groups.set(key, list);
  }
  for (const list of groups.values()) {
    if (list.length >= 2) {
      return [...list].sort((a, b) => a.gameNumber - b.gameNumber);
    }
  }
  return null;
}

function trimGame(game: ScheduleGameRef) {
  return {
    gamePk: game.gamePk,
    officialDate: game.officialDate,
    doubleHeader: game.doubleHeader,
    gameNumber: game.gameNumber,
    status: game.status,
    home: { id: game.homeTeamId, name: game.homeName },
    away: { id: game.awayTeamId, name: game.awayName },
  };
}

function flagCounts(games: ScheduleGameRef[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const game of games) {
    counts[game.doubleHeader] = (counts[game.doubleHeader] ?? 0) + 1;
  }
  return counts;
}

type PitcherLine = {
  gamePk: number;
  side: string | null;
  personId: number | null;
  fullName: string | null;
  numberOfPitches: number | null;
  battersFaced: number | null;
  inningsPitched: string | null;
};

function readPitcher(body: Uint8Array, gamePk: number): PitcherLine {
  const empty: PitcherLine = {
    gamePk,
    side: null,
    personId: null,
    fullName: null,
    numberOfPitches: null,
    battersFaced: null,
    inningsPitched: null,
  };
  const parsed = parseJson(body);
  if (!isRecord(parsed) || !isRecord(parsed.teams)) {
    return empty;
  }
  for (const side of ["home", "away"]) {
    const team = parsed.teams[side];
    if (!isRecord(team) || !Array.isArray(team.pitchers)) {
      continue;
    }
    const personId = team.pitchers.find((id) => typeof id === "number");
    if (typeof personId !== "number" || !isRecord(team.players)) {
      continue;
    }
    const player = team.players[`ID${personId}`];
    if (!isRecord(player) || !isRecord(player.stats) || !isRecord(player.stats.pitching)) {
      continue;
    }
    const pitching = player.stats.pitching;
    const person = isRecord(player.person) ? player.person : {};
    return {
      gamePk,
      side,
      personId,
      fullName: typeof person.fullName === "string" ? person.fullName : null,
      numberOfPitches:
        typeof pitching.numberOfPitches === "number" ? pitching.numberOfPitches : null,
      battersFaced: typeof pitching.battersFaced === "number" ? pitching.battersFaced : null,
      inningsPitched: typeof pitching.inningsPitched === "string" ? pitching.inningsPitched : null,
    };
  }
  return empty;
}

function readPitch(body: Uint8Array, gamePk: number) {
  const parsed = parseJson(body);
  const plays =
    isRecord(parsed) && isRecord(parsed.liveData) && isRecord(parsed.liveData.plays)
      ? parsed.liveData.plays.allPlays
      : [];
  if (!Array.isArray(plays)) {
    return { gamePk, found: false };
  }
  for (const play of plays) {
    if (!isRecord(play) || !Array.isArray(play.playEvents)) {
      continue;
    }
    for (const event of play.playEvents) {
      if (!isRecord(event) || !isRecord(event.pitchData)) {
        continue;
      }
      const speed = event.pitchData.startSpeed;
      if (typeof speed !== "number") {
        continue;
      }
      const details = isRecord(event.details) ? event.details : {};
      const type = isRecord(details.type) ? details.type : {};
      const count = isRecord(event.count) ? event.count : {};
      const breaks = isRecord(event.pitchData.breaks) ? event.pitchData.breaks : {};
      return {
        gamePk,
        pitchNumber: typeof event.pitchNumber === "number" ? event.pitchNumber : null,
        isPitch: event.isPitch === true || details.isPitch === true,
        pitchType: typeof type.code === "string" ? type.code : null,
        startSpeed: speed,
        spinRate: typeof breaks.spinRate === "number" ? breaks.spinRate : null,
        zone: typeof event.pitchData.zone === "number" ? event.pitchData.zone : null,
        result: typeof details.description === "string" ? details.description : null,
        balls: typeof count.balls === "number" ? count.balls : null,
        strikes: typeof count.strikes === "number" ? count.strikes : null,
      };
    }
  }
  return { gamePk, found: false };
}

type RosterRow = {
  personId: number;
  fullName: string | null;
  position: string | null;
  statusCode: string;
  statusDescription: string | null;
};

function readRoster(body: Uint8Array): RosterRow[] {
  const parsed = parseJson(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.roster)) {
    return [];
  }
  const rows: RosterRow[] = [];
  for (const entry of parsed.roster) {
    if (!isRecord(entry) || !isRecord(entry.person) || typeof entry.person.id !== "number") {
      continue;
    }
    const position = isRecord(entry.position) ? entry.position : {};
    const status = isRecord(entry.status) ? entry.status : {};
    rows.push({
      personId: entry.person.id,
      fullName: typeof entry.person.fullName === "string" ? entry.person.fullName : null,
      position: typeof position.abbreviation === "string" ? position.abbreviation : null,
      statusCode: typeof status.code === "string" ? status.code : "",
      statusDescription: typeof status.description === "string" ? status.description : null,
    });
  }
  return rows;
}

type PersonBits = {
  bats: string | null;
  throws: string | null;
  primaryPosition: string | null;
  debut: string | null;
};

function readPerson(body: Uint8Array): PersonBits | null {
  const parsed = parseJson(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.people)) {
    return null;
  }
  const person = parsed.people[0];
  if (!isRecord(person)) {
    return null;
  }
  const batSide = isRecord(person.batSide) ? person.batSide : {};
  const pitchHand = isRecord(person.pitchHand) ? person.pitchHand : {};
  const position = isRecord(person.primaryPosition) ? person.primaryPosition : {};
  return {
    bats: typeof batSide.code === "string" ? batSide.code : null,
    throws: typeof pitchHand.code === "string" ? pitchHand.code : null,
    primaryPosition: typeof position.abbreviation === "string" ? position.abbreviation : null,
    debut: typeof person.mlbDebutDate === "string" ? person.mlbDebutDate : null,
  };
}

function withPerson(row: RosterRow, people: Map<number, PersonBits>) {
  const bits = people.get(row.personId);
  return { ...row, ...(bits ?? {}) };
}

function writeEvidence(
  name: string,
  contents: string,
  url: string,
  fetchedAtValue: string,
  note: string,
): FixtureManifestEntry {
  const bytes = Buffer.byteLength(contents);
  if (bytes > FIXTURE_BYTE_CAP) {
    throw new Error(`${name} is ${bytes} bytes`);
  }
  const filePath = path.join(evidenceDir, name);
  writeFileSync(filePath, contents);
  return {
    path: `evidence/${name}`,
    url,
    fetched_at: fetchedAtValue,
    sha256: createHash("sha256").update(contents).digest("hex"),
    bytes,
    note,
  };
}

function mergeManifest(evidence: FixtureManifestEntry[]): void {
  const manifestPath = path.join(fixturesDir, "manifest.json");
  let current: FixtureManifest = { files: [] };
  try {
    const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (isRecord(parsed) && Array.isArray(parsed.files)) {
      current = { files: parsed.files as FixtureManifestEntry[] };
    }
  } catch {
    current = { files: [] };
  }
  const kept = current.files.filter((file) => !file.path.startsWith("evidence/"));
  const next = { files: [...kept, ...evidence] };
  writeFileSync(manifestPath, `${JSON.stringify(next, null, 2)}\n`);
}

function writeLog(): void {
  const lines = [
    "# dugout-desk recon. Live requests only. Response bodies stay in .cache/mlb.",
    ...live.map(
      (entry) =>
        `${entry.startedAt} start ${entry.at} done ${entry.status} ${entry.bytes} ${entry.url}`,
    ),
    "",
  ];
  writeFileSync(path.join(fixturesDir, "recon-log.txt"), lines.join("\n"));
}

function liveGaps(): { min: number | null } {
  const times = live
    .map((entry) => Date.parse(entry.startedAt))
    .filter((value) => !Number.isNaN(value));
  let min: number | null = null;
  for (let index = 1; index < times.length; index += 1) {
    const current = times[index];
    const previous = times[index - 1];
    if (current === undefined || previous === undefined) {
      continue;
    }
    const gap = current - previous;
    if (min === null || gap < min) {
      min = gap;
    }
  }
  return { min };
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function parseJson(body: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

try {
  await main();
} catch (error) {
  if (error instanceof MlbGiveUpError) {
    appendFileSync(logPath, `gave up after ${error.attempts} attempts ${error.url}\n`);
  }
  throw error;
}
