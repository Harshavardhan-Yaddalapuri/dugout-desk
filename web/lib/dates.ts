import { SEASON_MAX, SEASON_MIN } from "@dugout-desk/api/config";
import { isCalendarDate } from "@dugout-desk/api/window";

export function classifyDate(value: string): "malformed" | "outside" | "ok" {
  if (!isCalendarDate(value)) {
    return "malformed";
  }
  const year = Number(value.slice(0, 4));
  if (year < SEASON_MIN || year > SEASON_MAX) {
    return "outside";
  }
  return "ok";
}
