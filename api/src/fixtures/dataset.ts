import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { optionState } from "../domain/option.js";
import type { BattedSide, StoredPlateAppearance } from "../domain/plate.js";
import type {
  Appearance,
  Dataset,
  Game,
  Hand,
  Person,
  Pitch,
  RosterStint,
  Team,
} from "../domain/types.js";
import { isRecord } from "../json.js";

export class FixtureMissingError extends Error {
  readonly filePath: string;

  constructor(filePath: string) {
    super(`missing fixture ${filePath}`);
    this.name = "FixtureMissingError";
    this.filePath = filePath;
  }
}

export class FixtureHashError extends Error {
  readonly filePath: string;

  constructor(filePath: string) {
    super(`sha256 mismatch for fixture ${filePath}`);
    this.name = "FixtureHashError";
    this.filePath = filePath;
  }
}

export class FixtureShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FixtureShapeError";
  }
}

export type FixtureManifestEntry = {
  path: string;
  url: string;
  fetched_at: string;
  sha256: string;
  bytes: number;
  note: string;
};

export type FixtureManifest = { files: FixtureManifestEntry[] };

export function verifyFixtures(dir: string): FixtureManifest {
  const manifestPath = path.join(dir, "manifest.json");
  let text: string;
  try {
    text = readFileSync(manifestPath, "utf8");
  } catch {
    throw new FixtureMissingError(manifestPath);
  }
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.files)) {
    throw new FixtureShapeError("manifest files must be an array");
  }
  const files: FixtureManifestEntry[] = [];
  for (const entry of parsed.files) {
    if (!isRecord(entry) || typeof entry.path !== "string") {
      throw new FixtureShapeError("manifest entry is missing path");
    }
    if (entry.path.includes("..") || path.isAbsolute(entry.path)) {
      throw new FixtureShapeError(`fixture path escapes the directory: ${entry.path}`);
    }
    const filePath = path.join(dir, entry.path);
    let body: Buffer;
    try {
      body = readFileSync(filePath);
    } catch {
      throw new FixtureMissingError(filePath);
    }
    const sha256 = createHash("sha256").update(body).digest("hex");
    if (typeof entry.sha256 !== "string" || sha256 !== entry.sha256) {
      throw new FixtureHashError(filePath);
    }
    if (typeof entry.bytes === "number" && entry.bytes !== body.byteLength) {
      throw new FixtureHashError(filePath);
    }
    files.push({
      path: entry.path,
      url: typeof entry.url === "string" ? entry.url : "",
      fetched_at: typeof entry.fetched_at === "string" ? entry.fetched_at : "",
      sha256,
      bytes: body.byteLength,
      note: typeof entry.note === "string" ? entry.note : "",
    });
  }
  return { files };
}

export function readDataset(dir: string): Dataset {
  verifyFixtures(dir);
  const filePath = path.join(dir, "sample.json");
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    throw new FixtureMissingError(filePath);
  }
  return parseDataset(JSON.parse(text));
}

export function parseDataset(value: unknown): Dataset {
  const record = asRecord(value, "dataset");
  return {
    dataVersion: asStringOrNull(record.dataVersion, "dataVersion"),
    teams: asArray(record.teams, "teams").map((row) => parseTeam(row)),
    people: asArray(record.people, "people").map((row) => parsePerson(row)),
    games: asArray(record.games, "games").map((row) => parseGame(row)),
    appearances: asArray(record.appearances, "appearances").map((row) => parseAppearance(row)),
    rosterStints: asArray(record.rosterStints, "rosterStints").map((row) => parseRosterStint(row)),
    pitches: asArray(record.pitches, "pitches").map((row) => parsePitch(row)),
    plateAppearances:
      record.plateAppearances === undefined
        ? []
        : asArray(record.plateAppearances, "plateAppearances").map((row) => parsePlate(row)),
  };
}

function parseTeam(value: unknown): Team {
  const row = asRecord(value, "team");
  return {
    id: asNumber(row.id, "team.id"),
    abbreviation: asString(row.abbreviation, "team.abbreviation"),
    league: asString(row.league, "team.league"),
    division: asString(row.division, "team.division"),
  };
}

function parsePerson(value: unknown): Person {
  const row = asRecord(value, "person");
  return {
    id: asNumber(row.id, "person.id"),
    fullName: asString(row.fullName, "person.fullName"),
    bats: asHand(row.bats, "person.bats"),
    throws: asHand(row.throws, "person.throws"),
    primaryPosition: asStringOrNull(row.primaryPosition, "person.primaryPosition"),
    debut: asStringOrNull(row.debut, "person.debut"),
  };
}

function parseGame(value: unknown): Game {
  const row = asRecord(value, "game");
  return {
    gamePk: asNumber(row.gamePk, "game.gamePk"),
    officialDate: asString(row.officialDate, "game.officialDate"),
    season: asNumber(row.season, "game.season"),
    gameType: asString(row.gameType, "game.gameType"),
    homeTeamId: asNumber(row.homeTeamId, "game.homeTeamId"),
    awayTeamId: asNumber(row.awayTeamId, "game.awayTeamId"),
    startTimeUtc: asStringOrNull(row.startTimeUtc, "game.startTimeUtc"),
    venueId: asNumberOrNull(row.venueId, "game.venueId"),
    venueName: absentText(row.venueName),
    homeProbableId: absentNumber(row.homeProbableId),
    awayProbableId: absentNumber(row.awayProbableId),
    status: asString(row.status, "game.status"),
    doubleheaderFlag: asString(row.doubleheaderFlag, "game.doubleheaderFlag"),
    resumedFromPk: asNumberOrNull(row.resumedFromPk, "game.resumedFromPk"),
    confidencePadding: row.confidencePadding === true,
  };
}

function parseAppearance(value: unknown): Appearance {
  const row = asRecord(value, "appearance");
  return {
    id: asNumber(row.id, "appearance.id"),
    gamePk: asNumber(row.gamePk, "appearance.gamePk"),
    personId: asNumber(row.personId, "appearance.personId"),
    teamId: asNumber(row.teamId, "appearance.teamId"),
    sequence: asNumber(row.sequence, "appearance.sequence"),
    isStarter: asBoolean(row.isStarter, "appearance.isStarter"),
    innings: asStringOrNull(row.innings, "appearance.innings"),
    battersFaced: asNumberOrNull(row.battersFaced, "appearance.battersFaced"),
    pitches: asNumberOrNull(row.pitches, "appearance.pitches"),
    runs: asNumberOrNull(row.runs, "appearance.runs"),
    earnedRuns: asNumberOrNull(row.earnedRuns, "appearance.earnedRuns"),
  };
}

function parseRosterStint(value: unknown): RosterStint {
  const row = asRecord(value, "rosterStint");
  return {
    id: asNumber(row.id, "rosterStint.id"),
    personId: asNumber(row.personId, "rosterStint.personId"),
    teamId: asNumber(row.teamId, "rosterStint.teamId"),
    fromDate: asString(row.fromDate, "rosterStint.fromDate"),
    toDate: asStringOrNull(row.toDate, "rosterStint.toDate"),
    rosterType: asString(row.rosterType, "rosterStint.rosterType"),
    position: asString(row.position, "rosterStint.position"),
    statusCode: optionalText(row.statusCode, "rosterStint.statusCode"),
    statusDescription: optionalText(row.statusDescription, "rosterStint.statusDescription"),
    optionState: optionState(optionalText(row.statusCode, "rosterStint.statusCode")),
  };
}

function parsePlate(value: unknown): StoredPlateAppearance {
  const row = asRecord(value, "plateAppearance");
  return {
    gamePk: asNumber(row.gamePk, "plateAppearance.gamePk"),
    atBatIndex: asNumber(row.atBatIndex, "plateAppearance.atBatIndex"),
    batterId: asNumber(row.batterId, "plateAppearance.batterId"),
    pitcherId: asNumber(row.pitcherId, "plateAppearance.pitcherId"),
    batSide: asBattedSide(row.batSide),
    pitchHand: asBattedSide(row.pitchHand),
    eventType: asString(row.eventType, "plateAppearance.eventType"),
    onBase: asBoolean(row.onBase, "plateAppearance.onBase"),
    countsInObp: asBoolean(row.countsInObp, "plateAppearance.countsInObp"),
  };
}

function asBattedSide(value: unknown): BattedSide {
  if (value === "L" || value === "R") {
    return value;
  }
  throw new FixtureShapeError("plate appearance side must be L or R");
}

function parsePitch(value: unknown): Pitch {
  const row = asRecord(value, "pitch");
  return {
    appearanceId: asNumber(row.appearanceId, "pitch.appearanceId"),
    pitchNumber: asNumber(row.pitchNumber, "pitch.pitchNumber"),
    isPitch: asBoolean(row.isPitch, "pitch.isPitch"),
    pitchType: asStringOrNull(row.pitchType, "pitch.pitchType"),
    velocity: asStringOrNull(row.velocity, "pitch.velocity"),
    spinRate: asNumberOrNull(row.spinRate, "pitch.spinRate"),
    zone: asNumberOrNull(row.zone, "pitch.zone"),
    result: asStringOrNull(row.result, "pitch.result"),
    balls: asNumberOrNull(row.balls, "pitch.balls"),
    strikes: asNumberOrNull(row.strikes, "pitch.strikes"),
  };
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new FixtureShapeError(`${label} must be an object`);
  }
  return value;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new FixtureShapeError(`${label} must be an array`);
  }
  return value;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new FixtureShapeError(`${label} must be a string`);
  }
  return value;
}

function optionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return asString(value, label);
}

function absentText(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new FixtureShapeError("optional text was not a string");
  }
  return value;
}

function absentNumber(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new FixtureShapeError("optional number was not a number");
  }
  return value;
}

function asStringOrNull(value: unknown, label: string): string | null {
  if (value === null) {
    return null;
  }
  return asString(value, label);
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new FixtureShapeError(`${label} must be a number`);
  }
  return value;
}

function asNumberOrNull(value: unknown, label: string): number | null {
  if (value === null) {
    return null;
  }
  return asNumber(value, label);
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new FixtureShapeError(`${label} must be a boolean`);
  }
  return value;
}

function asHand(value: unknown, label: string): Hand | null {
  if (value === null) {
    return null;
  }
  if (value === "L" || value === "R" || value === "S") {
    return value;
  }
  throw new FixtureShapeError(`${label} must be L, R, S, or null`);
}
