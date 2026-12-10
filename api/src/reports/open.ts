import { sharedPool } from "../db/pool.js";
import { PostgresReportStore } from "./postgres.js";
import { type ReportStore, sharedLimiter, sharedMemoryReports } from "./report.js";

export function openReportStore(env: NodeJS.ProcessEnv = process.env): ReportStore {
  const requested = env.DATA_MODE ?? "fixtures";
  const mode = requested.trim() === "" ? "fixtures" : requested.trim();
  if (mode === "postgres") {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required");
    }
    return new PostgresReportStore(sharedPool(databaseUrl));
  }
  if (mode === "fixtures") {
    return sharedMemoryReports();
  }
  throw new Error(`unknown DATA_MODE ${mode}`);
}

export { lookupCell } from "./lookup.js";
export {
  clientHash,
  clientKey,
  escapeText,
  ReportLimiter,
  readReportBody,
  submitReport,
  tokenMatches,
} from "./report.js";
export { sharedLimiter };
