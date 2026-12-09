import { readFileSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../json.js";
import { defaultFixturesDir } from "../paths.js";
import type { BoardPitcher } from "../rules/board.js";

export type BoardFile = {
  dataVersion: string;
  generatedAt: string;
  asOf: string;
  pitchers: BoardPitcher[];
};

export function loadBoard(dir = defaultFixturesDir()): BoardFile {
  const filePath = path.join(dir, "board.json");
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (
    !isRecord(parsed) ||
    typeof parsed.dataVersion !== "string" ||
    typeof parsed.generatedAt !== "string" ||
    typeof parsed.asOf !== "string" ||
    !Array.isArray(parsed.pitchers)
  ) {
    throw new Error("board.json is missing dataVersion, generatedAt, asOf, or pitchers");
  }
  return {
    dataVersion: parsed.dataVersion,
    generatedAt: parsed.generatedAt,
    asOf: parsed.asOf,
    pitchers: parsed.pitchers as BoardPitcher[],
  };
}
