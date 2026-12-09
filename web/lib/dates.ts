import { SEASON_MAX, SEASON_MIN } from "@dugout-desk/api/config";

export function classifyDate(value: string): "malformed" | "outside" | "ok" {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return "malformed";
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return "malformed";
  }
  if (year < SEASON_MIN || year > SEASON_MAX) {
    return "outside";
  }
  return "ok";
}
